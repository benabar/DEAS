//! Overdrive (docs/PLAN.md UX-34): `options.speed` makes a generation faster at a small price.
//! `fast` = sparse attention, and the step cache in long schedules; `overdrive` = that, and the first steps of a turbo run on a smaller canvas. Only setups
//! that were measured are used; everything else keeps the plain graph, with the reason in `Plan::left_out`.
use serde_json::{json, Value};

pub(crate) const SPARSE_NODE: &str = "BlockSparseAttention";
pub(crate) const GROW_NODE: &str = "DEAS_OverdriveGrow";
pub(crate) const CACHE_NODE: &str = "MiniMaxH3Cache";
/// Steps from which a schedule is no longer a turbo one.
const TURBO_STEPS: u64 = 10;
/// Steps from which the step cache pays: 737 s to 213 s at 30 steps, together with the sparse attention.
/// At 8 steps every skipped one shows.
const CACHE_STEPS: u64 = 20;
/// The first steps may be small as long as the noise stays at this level. Measured on MiniMax H3: clean
/// at 0.943 and 0.952, petals and threads in the picture at 0.909.
const COARSE_SIGMA: f64 = 0.94;
/// Edges of the small canvas: near two thirds (measured clean; one half draws contours), same shape.
const GRID: u64 = 32;
const SCALE: f64 = 2.0 / 3.0;
const SCALES: std::ops::RangeInclusive<f64> = 0.6..=0.75;
const SHAPE_ERROR: f64 = 0.01;

/// Video tokens from which small first steps save time: 14,000 (832x480, 5 s) took as long as without them,
/// 35,000 (1152x672, 6.6 s) took 80 s instead of 95 s.
const COARSE_TOKENS: u64 = 24_000;

/// Below this the node keeps to the dense attention, which is as quick there.
const SPARSE_TOKENS: u64 = 12_288;

/// Video tokens of a run; `None` = a family without measured settings.
fn tokens(i: &Value) -> Option<u64> {
    let n = |k: &str| i[k].as_u64().unwrap_or(0);
    let (cell, latents) = match i["family"].as_str()? {
        // 17 frames are 5 latent ones, the last 5 are 2.
        "minimax-h3" => (32, n("frames") / 17 * 5 + 2),
        "ltx-2" => (32, n("frames").saturating_sub(1) / 8 + 1),
        "wan" => (16, n("frames").saturating_sub(1) / 4 + 1),
        _ => return None,
    };
    Some(n("width") / cell * (n("height") / cell) * latents)
}

/// What a run's `options.speed` comes to.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Plan {
    pub(crate) sparse: bool,
    /// Width, height and number of the small first steps.
    pub(crate) coarse: Option<(u64, u64, u64)>,
    /// Skips steps that change little.
    pub(crate) cache: bool,
    /// Why something asked for is not used (`studio.speed.reason.*`; mirrored by overdrive.ts).
    pub(crate) left_out: Option<&'static str>,
}

pub(crate) fn valid(o: &Value) -> bool {
    o.get("speed")
        .is_none_or(|s| s == "fast" || s == "overdrive")
}

/// The canvas of the small steps: the nearest to two thirds that has the shape of the large one.
fn small_canvas(width: u64, height: u64) -> Option<(u64, u64)> {
    let ratio = width as f64 / height as f64;
    let mut best: Option<(f64, u64, u64)> = None;
    for h in (GRID..height).step_by(GRID as usize) {
        for w in (GRID..width).step_by(GRID as usize) {
            let scale = ((w * h) as f64 / (width * height) as f64).sqrt();
            let error = (w as f64 / h as f64 / ratio - 1.0).abs();
            if !SCALES.contains(&scale) || error > SHAPE_ERROR {
                continue;
            }
            let cost = 10.0 * error + (scale - SCALE).abs();
            if best.is_none_or(|(b, ..)| cost < b) {
                best = Some((cost, w, h));
            }
        }
    }
    best.map(|(_, w, h)| (w, h))
}

/// Steps of ComfyUI's `simple` schedule with this shift that stay at or above `COARSE_SIGMA`.
fn coarse_steps(steps: u64, shift: f64) -> u64 {
    (1..steps)
        .take_while(|k| {
            let t = (1000 - k * 1000 / steps) as f64 / 1000.0;
            shift * t / (1.0 + (shift - 1.0) * t) >= COARSE_SIGMA
        })
        .count() as u64
}

pub(crate) fn plan(i: &Value) -> Plan {
    let o = &i["options"];
    let Some(speed) = o["speed"].as_str() else {
        return Plan::default();
    };
    let out = |reason| Plan {
        left_out: Some(reason),
        ..Default::default()
    };
    let Some(tokens) = tokens(i) else {
        return out("family");
    };
    if o.get("compile").is_some() {
        return out("compile");
    }
    if i["h3"].get("transition").is_some() {
        return out("transition");
    }
    if tokens < SPARSE_TOKENS {
        return out("tiny");
    }
    let continuity = &i["h3"]["continuity"];
    let kept = continuity["capture"] == true
        || continuity["sourceId"]
            .as_str()
            .is_some_and(|s| !s.is_empty());
    let steps = i["steps"].as_u64().unwrap_or(0);
    // Not measured with Continuity and Multi-pass, nor with Dials, which change single steps on purpose.
    let cache = i["family"] == "minimax-h3"
        && steps >= CACHE_STEPS
        && !kept
        && i.get("multiPass").is_none()
        && o.get("cache").is_none()
        && crate::jobs_video::active_dials(i).next().is_none();
    let sparse = |left_out| Plan {
        sparse: true,
        cache,
        left_out,
        ..Default::default()
    };
    if speed == "fast" {
        return sparse(None);
    }
    if i["family"] != "minimax-h3" {
        return sparse(Some("fastOnly"));
    }
    if kept {
        // The pack stores the take straight from the sampler its Director drives, at its canvas.
        return sparse(Some("continuity"));
    }
    if i.get("multiPass").is_some() {
        return sparse(Some("multiPass"));
    }
    if o.get("cache").is_some() {
        return sparse(Some("cache"));
    }
    if steps > TURBO_STEPS {
        return sparse(Some("steps"));
    }
    if i["sampler"] != "euler" || i["scheduler"] != "simple" {
        return sparse(Some("schedule"));
    }
    let count = coarse_steps(steps, i["h3"]["shiftVideo"].as_f64().unwrap_or(0.0));
    if count == 0 {
        return sparse(Some("schedule"));
    }
    let edge = |k: &str| i[k].as_u64().unwrap_or(0);
    if tokens < COARSE_TOKENS {
        return sparse(Some("small"));
    }
    match small_canvas(edge("width"), edge("height")) {
        Some((w, h)) => Plan {
            sparse: true,
            coarse: Some((w, h, count)),
            ..Default::default()
        },
        None => sparse(Some("size")),
    }
}

/// Sparse attention on the model. It belongs in front of the Dial Rack: both patch the transformer
/// blocks, the rack wraps what it finds, this node replaces it.
pub(crate) fn sparse_attention(g: &mut Value, id: &str, model: Value, i: &Value) -> Value {
    let plan = plan(i);
    if !plan.sparse {
        return model;
    }
    let mut inputs = json!({"model":model,"start_percent":0.0,"end_percent":1.0,"dense_blocks":"",
        "min_tokens":SPARSE_TOKENS,"extra_tokens":256,
        // Prompt, references and sound of H3 stay exact: without that the character changes.
        "sink_conditioning":"exact_kv_and_rows","verbose":false});
    if i["family"] == "minimax-h3" {
        inputs["selection"] = json!("sol-attn");
        inputs["selection.tau"] = json!(1.3);
    } else {
        // Measured on LTX 2.3: Sol let go of the first frame, Spark stays with it. Wan is closer to its
        // normal result with Spark, too.
        inputs["selection"] = json!("spark-attn");
        inputs["selection.keep_percent"] = json!(20.0);
    }
    g[id] = json!({"class_type":SPARSE_NODE,"inputs":inputs});
    if !plan.cache {
        return json!([id, 0]);
    }
    let cache = format!("{id}H");
    g[&cache] = json!({"class_type":CACHE_NODE,"inputs":{"model":[id,0],"reuse_threshold":0.05,
        "start_percent":0.15,"end_percent":0.9,"max_steps":2,"device":"auto","verbose":false}});
    json!([cache, 0])
}

/// The first steps of sampler `5` on a smaller canvas: the Director and everything between it and the
/// guider once more at that size, then `GROW_NODE` in front of the remaining steps.
pub(crate) fn coarse_start(g: &mut Value, i: &Value) {
    let Some((width, height, count)) = plan(i).coarse else {
        return;
    };
    let mut copies = serde_json::Map::new();
    let conditioning = small_copy(g, &g["B"]["inputs"]["conditioning"], &mut copies);
    let latent = small_copy(g, &g["5"]["inputs"]["latent_image"], &mut copies);
    copies["ODCD"]["inputs"]["width"] = json!(width);
    copies["ODCD"]["inputs"]["height"] = json!(height);
    g.as_object_mut().unwrap().extend(copies);
    g["ODB"] = g["B"].clone();
    g["ODB"]["inputs"]["conditioning"] = conditioning;
    let schedule = g["5"]["inputs"]["sigmas"].clone();
    g["ODS"] = json!({"class_type":"SplitSigmas","inputs":{"sigmas":schedule,"step":count}});
    let mut first = g["5"].clone();
    first["inputs"]["guider"] = json!(["ODB", 0]);
    first["inputs"]["sigmas"] = json!(["ODS", 0]);
    first["inputs"]["latent_image"] = latent;
    g["OD5"] = first;
    let seed = (i["seed"].as_u64().unwrap_or(0) + 1) % 9_007_199_254_740_992;
    g["ODG"] = json!({"class_type":GROW_NODE,"inputs":{"sample":["OD5",0],"clean":["OD5",1],
        "target":g["5"]["inputs"]["latent_image"],"sigmas":["ODS",0],"rest":["ODS",1],"seed":seed}});
    g["ODN"] = json!({"class_type":"DisableNoise","inputs":{}});
    let inputs = &mut g["5"]["inputs"];
    inputs["noise"] = json!(["ODN", 0]);
    inputs["sigmas"] = json!(["ODG", 1]);
    inputs["latent_image"] = json!(["ODG", 0]);
}

/// The link's node as an `ODC…` copy when the Director `D` stands behind it, with its inputs copied the same way.
fn small_copy(g: &Value, link: &Value, copies: &mut serde_json::Map<String, Value>) -> Value {
    fn behind(g: &Value, id: &str) -> bool {
        id == "D"
            || g[id]["inputs"].as_object().is_some_and(|inputs| {
                inputs
                    .values()
                    .any(|v| v[0].as_str().is_some_and(|id| behind(g, id)))
            })
    }
    let Some(id) = link[0].as_str().filter(|id| behind(g, id)) else {
        return link.clone();
    };
    let copy = format!("ODC{id}");
    if !copies.contains_key(&copy) {
        let mut node = g[id].clone();
        if id != "D" {
            for value in node["inputs"].as_object_mut().unwrap().values_mut() {
                *value = small_copy(g, value, copies);
            }
        }
        copies.insert(copy.clone(), node);
    }
    json!([copy, link[1]])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn turbo(speed: &str) -> Value {
        let mut i = crate::jobs_video::tests::h3();
        i["width"] = json!(1344);
        i["height"] = json!(768);
        i["steps"] = json!(8);
        i["frames"] = json!(158);
        i["options"] = json!({ "speed": speed });
        i
    }
    fn compile(i: &Value) -> Value {
        crate::jobs::compile(i).unwrap()
    }

    #[test]
    fn small_steps_follow_the_noise_and_the_shape() {
        // The measured setups: 3 of 8 steps, 2 of 6.
        for (steps, shift, count) in [
            (8, 10.0, 3),
            (6, 10.0, 2),
            (4, 10.0, 1),
            (8, 3.0, 1),
            (8, 2.0, 0),
        ] {
            assert_eq!(coarse_steps(steps, shift), count, "{steps} at {shift}");
        }
        assert_eq!(small_canvas(1344, 768), Some((896, 512)));
        for (w, h) in [
            (832, 480),
            (768, 1344),
            (1920, 1088),
            (1024, 1024),
            (1280, 736),
        ] {
            let (sw, sh) = small_canvas(w, h).unwrap();
            assert!(sw % 32 == 0 && sh % 32 == 0);
            assert!((sw as f64 / sh as f64 / (w as f64 / h as f64) - 1.0).abs() <= 0.01);
        }
        assert_eq!(small_canvas(96, 64), None);
    }

    #[test]
    fn fast_adds_only_the_sparse_attention_in_front_of_everything_else() {
        let mut i = turbo("fast");
        i["dials"] = json!([{"dial":"dials/h3_motion.safetensors","strength":1.5}]);
        let fast = compile(&i);
        i["options"] = Value::Null;
        i.as_object_mut().unwrap().remove("options");
        let mut plain = compile(&i);
        assert_eq!(fast["OD"]["inputs"]["model"], json!(["1", 0]));
        assert_eq!(fast["DR"]["inputs"]["model"], json!(["OD", 0]));
        plain["DR"]["inputs"]["model"] = json!(["OD", 0]);
        plain["OD"] = fast["OD"].clone();
        assert_eq!(fast, plain);
    }

    #[test]
    fn a_long_schedule_gets_the_step_cache_instead_of_small_steps() {
        let mut i = turbo("overdrive");
        i["steps"] = json!(30);
        i["sampler"] = json!("res_multistep");
        let g = compile(&i);
        assert_eq!(g["ODH"]["class_type"], CACHE_NODE);
        assert_eq!(g["ODH"]["inputs"]["model"], json!(["OD", 0]));
        assert_eq!(g["D"]["inputs"]["fl2va_model"], json!(["ODH", 0]));
        assert!(g.get("ODG").is_none());
        assert_eq!(plan(&i).left_out, Some("steps"));
        i["options"]["speed"] = json!("fast");
        assert_eq!(compile(&i)["ODH"], g["ODH"]);
        for change in [
            json!({"steps":19}),
            json!({"dials":[{"dial":"dials/h3_motion.safetensors","strength":1.5}]}),
            json!({"multiPass":{"passes":2,"steps":4,"denoise":0.3}}),
            json!({"options":{"speed":"fast","cache":{"node":"EasyCache","threshold":0.05}}}),
        ] {
            let mut other = i.clone();
            other
                .as_object_mut()
                .unwrap()
                .extend(change.as_object().unwrap().clone());
            let plan = plan(&other);
            assert!(plan.sparse && !plan.cache, "{change}");
        }
    }

    #[test]
    fn ltx_and_wan_take_spark_on_every_model_they_sample() {
        let mut ltx = crate::jobs_video::tests::ltx();
        let mut wan = crate::jobs_video::tests::wan();
        for (i, loaders) in [(&mut ltx, 1), (&mut wan, 2)] {
            i["options"] = json!({"speed":"overdrive"});
            assert_eq!(plan(i).left_out, Some("fastOnly"));
            let g = compile(i);
            let nodes: Vec<&Value> = g
                .as_object()
                .unwrap()
                .values()
                .filter(|n| n["class_type"] == SPARSE_NODE)
                .collect();
            assert_eq!(nodes.len(), loaders);
            for n in nodes {
                assert_eq!(n["inputs"]["selection"], "spark-attn");
                assert!(n["inputs"].get("selection.tau").is_none());
            }
            assert!(g.get("ODG").is_none());
        }
        ltx["width"] = json!(832);
        ltx["height"] = json!(480);
        assert_eq!(plan(&ltx).left_out, Some("tiny"));
    }

    #[test]
    fn overdrive_samples_the_first_steps_small_and_hands_over() {
        let g = compile(&turbo("overdrive"));
        assert_eq!(g["ODCD"]["inputs"]["width"], 896);
        assert_eq!(g["ODCD"]["inputs"]["height"], 512);
        assert_eq!(g["D"]["inputs"]["width"], 1344);
        assert_eq!(
            g["ODCD"]["inputs"]["timeline_data"],
            g["D"]["inputs"]["timeline_data"]
        );
        assert_eq!(g["ODG"]["inputs"]["target"], json!(["G", 1]));
        assert_eq!(g["ODCG"]["inputs"]["guide"], json!(["ODCD", 0]));
        assert_eq!(g["ODS"]["inputs"], json!({"sigmas":["Z",0],"step":3}));
        assert_eq!(g["OD5"]["inputs"]["noise"], json!(["N", 0]));
        assert_eq!(g["OD5"]["inputs"]["sigmas"], json!(["ODS", 0]));
        assert_eq!(g["5"]["inputs"]["guider"], json!(["B", 0]));
        assert_eq!(g["5"]["inputs"]["latent_image"], json!(["ODG", 0]));
        assert_eq!(g["5"]["inputs"]["sigmas"], json!(["ODG", 1]));
        assert_eq!(g["ODB"]["inputs"]["model"], g["B"]["inputs"]["model"]);
        // Every link leads to a node.
        for (id, node) in g.as_object().unwrap() {
            for (name, value) in node["inputs"].as_object().unwrap() {
                if let Some(target) = value[0].as_str().filter(|_| value[1].is_u64()) {
                    assert!(g.get(target).is_some(), "{id}.{name} -> {target}");
                }
            }
        }
    }

    #[test]
    fn unmeasured_setups_keep_the_sparse_attention_alone_or_nothing() {
        let left = |change: &dyn Fn(&mut Value)| {
            let mut i = turbo("overdrive");
            change(&mut i);
            plan(&i)
        };
        for (reason, change) in [
            (
                "steps",
                (&|i: &mut Value| i["steps"] = json!(15)) as &dyn Fn(&mut Value),
            ),
            ("schedule", &|i| i["sampler"] = json!("res_multistep")),
            ("schedule", &|i| i["h3"]["shiftVideo"] = json!(1)),
            ("small", &|i| {
                i["width"] = json!(832);
                i["height"] = json!(480);
                i["frames"] = json!(124);
            }),
            ("cache", &|i| {
                i["options"]["cache"] = json!({"node":"EasyCache","threshold":0.05})
            }),
            ("multiPass", &|i| {
                i["multiPass"] = json!({"passes":2,"steps":4,"denoise":0.3})
            }),
            ("continuity", &|i| {
                i["h3"]["continuity"] = json!({"session":"s","sourceId":"","capture":true})
            }),
        ] {
            let plan = left(change);
            assert!(plan.sparse && plan.coarse.is_none(), "{reason}");
            assert_eq!(plan.left_out, Some(reason));
        }
        for (reason, change) in [
            (
                "family",
                (&|i: &mut Value| i["family"] = json!("minimax-h3-hyperflow"))
                    as &dyn Fn(&mut Value),
            ),
            ("compile", &|i| i["options"]["compile"] = json!("inductor")),
            ("tiny", &|i| {
                i["width"] = json!(512);
                i["height"] = json!(512);
                i["frames"] = json!(90);
            }),
        ] {
            assert_eq!(
                left(change),
                Plan {
                    left_out: Some(reason),
                    ..Default::default()
                }
            );
        }
        assert_eq!(plan(&crate::jobs_video::tests::h3()), Plan::default());
    }
}
