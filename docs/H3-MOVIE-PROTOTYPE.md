# Movie Maker REF2VA compiler feasibility

## Decision

Develop the production feature inside DEAS. The existing Movie Maker owns the scene timeline, revision history, stale-result guards and assembly. Studio already owns the reference library and the native job compiler already emits the MiniMax H3 Director graph. A separate application could use the documented Agent API for discrete REF2VA takes and assembly. It would also have to own a second project format, asset placement, authentication, queue state, preview and revision handling. The isolated browser prototype in this branch uses the API-shaped fields to test the boundary without integrating either execution path.

This port is based on official DEAS tag `v0.4.37` at `c94dc4032086cfed5648cdfd231e9d3f49d26699`. The browser preview remains isolated. The native regression passes its approved fixture through the stock Agent API queue handler, the durable spool, native preparation and confirmed HTTP submission.

## Audit

| Area | Finding | Production disposition |
| --- | --- | --- |
| [Movie manifest](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src/lib/movieManifest.ts) | Versioned scene items, revisions, media roles and scene input lists already exist. Dialogue carries speaker text, and scene inputs carry media paths and RefMod names. The [native store](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src-tauri/src/movie_store.rs) validates on save and reopen and writes through a flushed temporary file. The manifest does not link each dialogue speaker to a stable, typed cast identity and owned assets. | Extend the existing manifest and Rust movie store with a versioned cast/location and scene binding extension. Keep legacy manifest reads and the current generation path for older movies. Require explicit bindings before enabling deterministic mode for a legacy scene. |
| [Movie Forge](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src/lib/movieForge.ts) | The brief serializes dialogue and describes numbered references. Forge returns text and warnings. The fingerprint tracks what Forge saw, but cannot certify speaker/asset ownership or verbatim dialogue. | Retain LLM configuration, cancellation and narrative suggestions. Use closed, typed proposals with permanent IDs for deterministic scenes. Make technical reference selection a trusted editor operation. |
| [Movie segments](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src/lib/movieSegments.ts) | `shotPrompt` can trim forged text, apply `withRefmodTags` and add a copied-song instruction. Seamless chains merge references across scenes. These are valid legacy behaviors, but a scene-level approval before those transformations cannot identify the outgoing payload. | Use the approved native compile result for deterministic discrete takes. For a future seamless chain, prepare the complete chain and approve its effective reference ordering and prompt after continuity composition. |
| [References panel](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src/features/studio/ReferencesPanel.tsx) | Roles and character labels are editor metadata. Timeline slot indices are lane-specific. The engine numbers images, videos and audio independently. Sound paired with video can take an audio number before standalone tracks. | Keep media selection, tile previews and uploads. Derive wire order from one authoritative binding list. Never key dialogue or cast ownership on a tile position. |
| [Agent API](https://github.com/darksidewalker/DEAS/blob/v0.4.37/docs/AGENT-API.md) and [fill plane](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src-tauri/src/agent_api/fill_plane.rs) | The REF2VA queue shape accepts `positivePrompt`, arrays `images`, `videos`, `audio` and top-level `refmods`. It builds the Director media rows by lane and accepts trims on audio/video objects. Models, VAE, sampling and output settings are needed for a real request. Section 5.3 documents the separate H3 join operation. | Keep native model discovery, preflight, queue, job ownership, cancellation and assembly. Use the same input/graph contract for the approval preview. |
| [Native video graph](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src-tauri/src/jobs_video.rs) | The Director graph takes its `prompt` from `positivePrompt`, with empty builder state and a timeline containing ordered media and RefMods. The native validator caps explicit audio and video trim totals separately at 15 seconds. | Capture native graph inputs before dispatch. Include the model, settings and asset revisions in the approval, and check them again at execution. |
| [DaSiWa Forge](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/nodes/h3_forge.py), [prompting](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/nodes/h3_prompting.py) and [tests](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/tests/test_h3_forge.py) | Forge parses an LLM draft, can repair cut timestamps and returns mechanical warnings. `check_prompt` checks cut order, duration and length. `media_citation_warnings` checks numbered citation existence. Existing tests cover mixed media labels, group instructions and time/citation cases. Forge Easy already assigns some visual subjects deterministically. These mechanisms do not certify dialogue ownership. | Keep the Forge checks as advisory. Block invalid owned asset bindings and dialogue before submission. |
| [DaSiWa REF2VA syntax](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/data/h3_syntax_notes/ref2va.md), [Director](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/nodes/nodes_minimax_h3_director.py) and [Comfy native guide](https://github.com/Comfy-Org/docs/blob/main/tutorials/video/minimax/minimax-h3-native.mdx#prompting-tips-2) | The six sections apply to REF2VA. A Subject is a semantic identity, a Picture is a visual input, and a voice reference can be paired to a Subject and speech ID for timbre guidance. The Director expands `<RefMod N>` aliases to per-kind labels after the timeline media. A bundle can contain multiple latent entries. | Validate actual bundle contents before approval. An approved Director input and the resolved conditioning prompt are different inspection points. Compare the exact input at dispatch, then inspect the Director's resolved labels against the approved bindings. |
| CGlide and any separate Prompt Check tool | No CGlide installation, source, docs or separate Prompt Check artifact were found in the accessible workspace and download folders. DaSiWa's source-level `check_prompt` was inspectable. | Keep CGlide integration open until its documentation and installed version can be inspected. |

The DEAS branch remains under GPL-3.0-or-later. DaSiWa publishes GPLv3 license terms. The prototype reuses local DEAS helpers and uses original fixture text. The upstream references above document the observed contracts.

## Offline prototype

The prototype uses a versioned JSON project containing characters, places, owned assets, scene cast, outfits, expressions, placement, shots, lines and field locks. It saves to a dedicated browser-local key. Filenames, trims and RefMod kinds are fixture catalog metadata. The preview has no application credentials or backend transport. The visible capture omits real model, VAE, output and sampling settings.

- The planner can propose narrowly scoped scene edits, including shot descriptions, visible cast IDs and structured lines. Media handles, technical numbers and eligibility remain under the user's control. Unknown fields or a different scene ID fail before applying an edit. Approved dialogue is emitted by the compiler using the stored words. Each line is emitted once, and duplicate IDs or repeated normalized words for the same speaker fail the take. Camera and outfit edits do not change story data or dialogue.
- The compiler walks the active cast and place only, resolves asset ownership and orders each media lane. It allocates Subject numbers by scene cast order, media labels by lane order and speech IDs by first spoken line. Direct attempts to swap an owned asset fail even at the trusted-editor boundary. Absent IDs and literal names of absent catalog characters in narrative descriptions are blocked. Semantic review of free prose, aliases and fictional additions remains an editorial task.
- The bounded REF2VA profile accepts at most one standalone voice per speaking character, silent 24 fps video motion references and image-only single-entry RefMods. It checks the H3 frame grid, cut times, timeline counts, conservative expanded RefMod budgets, clip trims and aggregate audio/video seconds. The 7,000-character cap is a conservative family setting. Dialogue uses on-screen speakers, scene-wide first-appearance speech IDs and one line per speech event.
- Edits validate a candidate project before applying it. Locks identify fields by stable paths and block replacement of locked child values. Approval captures the serialized compile result. Mock capture refuses a stale or cross-scene approval and emits the same prompt and ordered reference fields. A reopen validates the saved schema and restores the approval only if it still matches the current scene.

The preview compiler is TypeScript and limited to this fixture because it runs in the browser without a native runtime. Production must port authoritative validation and compilation to Rust, persist the extension in the Movie Maker store, keep the current local asset services, and compare the preview with the native result. Route blocking compiler diagnostics through DEAS Logs with operation and scene/job identity. Keep full prompt text and media details out of operational logs by default.

### Run locally

From the branch worktree with the existing DEAS dependencies available, run `npm run dev` and use the Vite route `/tools/h3-movie-prototype/`. The two scenes share Mara. The café also uses Théo and Inès, and the platform excludes both. In the café, open **Simulation cases** and try the three swaps, a missing asset, a duplicate line and reversing speech order. On the platform, try **Absent character**. Approve, capture, edit the camera, lock it, save, reload and reopen to see approval and lock recovery. Browser data is isolated by its preview origin.

Run the compiler regression cases with:

```sh
node --experimental-strip-types --test tests/h3MoviePrototype.test.ts
```

Run the browser fixture check while Vite is serving the route, using an installed Playwright and Chromium:

```sh
python tools/h3-movie-prototype/verify_preview.py --url http://127.0.0.1:1420/tools/h3-movie-prototype/
```

Pass `--chromium` to select an installed Chromium binary and `--screenshot` to record the initial board.

## Director request verification

The frontend regression keeps [the checked-in cases](../tests/fixtures/h3_movie_director_cases.json) equal to the current compiler's approved and captured values. Four cases cover the café with a trimmed motion clip, reversed dialogue while the file bindings stay fixed, reversed cast with the newly numbered image/voice/RefMod selections, and the platform without the other characters or any RefMod. The compiler omits unused `refmods` before approval because DEAS v0.4.37 requires at least one entry when the field is present.

The native regression adds an explicit synthetic model/VAE envelope, passes those exact approved REF2VA fields to the stock queue handler, rebuilds the flat intent from the durable queue row, then prepares and confirms the job in the stock `Jobs` path. Its local stand-in answers `object_info` and captures the actual HTTP `POST /prompt`. The assertions compare the Director prompt as UTF-8 bytes and compare every ordered media row, file, lane slot, clip trim, RefMod slot, name, strength and description. The Director wire shape adds item IDs and enabled flags and represents trims as seconds. The check also covers mode, frame rate, duration, empty builder state and absence of prompt blocks. It checks that prepare and unconfirmed submit produce zero POSTs and that the confirmed plan cannot submit twice.

The fixture uses the real queue handler with synthetic library entries. HTTP auth, cycle scheduling, real media and models, and DaSiWa execution are outside this seam. The transport test exercises the graph received at the backend boundary. It cannot certify alias expansion or conditioning inside the Director.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib \
  movie_h3_approval_reaches_the_director_prompt_post -- --nocapture
```

The `MOVIE_H3_DIRECTOR_CAPTURE` lines contain the Director requests captured from the four synthetic cases.

## Verification on the branch

- The core suite passed 424 tests, including eight prototype tests. Five targeted Vitest files passed 110 tests covering Movie Maker, Movie Forge, the run path and stale results.
- The standalone Chromium fixture passed its approval, edits, locks, save/reopen and narrow viewport checks. The production web build passed. The pinned Playwright 1.64.1 layout gate ran with the installed Chromium 156 and passed 605 checks across 12 tabs, including the negative control.
- The directed request test passed for all four cases. The native regression filters passed 73 Agent API intent tests, 104 video recipe tests and 23 native H3 tests. The 11 separately marked ignored video tests were skipped.
- Evidence captures the request over loopback. Native desktop playback, the installed Director's resolution of references and real rendering remain unverified.

## Acceptance gates for the existing H3 runtime

See the [Windows build and isolated engine procedure](H3-MOVIE-WINDOWS.md) for the commands and the guest acceptance checklist.

1. Inspect the installed DEAS, ComfyUI and DaSiWa revisions, select an existing REF2VA model and listed VAEs, then probe authorized local assets and actual RefMod contents. Validate duration, frame rate, streams, trims and stable asset identities at the native boundary. Confirm read access to CGlide and any separate Prompt Check.
2. Repeat the comparison with an authorized real ComfyUI/DaSiWa installation. Inspect the resolved labels and conditioning, including alias expansion and the missing/corrupt-bundle failure path. Check Unicode dialogue and no silent model, trim or file substitutions.
3. Render the two takes locally, listen for voice-to-speaker, dialogue fidelity and intelligibility, and look for cast identity, absence of the waitress on the platform, wardrobe changes, camera timing and continuity. Check assembly and audio sync using the existing DEAS paths. Describe Linux and Windows native evidence independently before any production integration.
