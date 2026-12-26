import test from 'node:test';
import assert from 'node:assert/strict';
import { coarseSteps, smallCanvas, speedOf, speedPlan, withoutOverdrive, type SpeedRun } from '../src/lib/overdrive.ts';
import { generationSettings } from '../src/lib/imageMetadata.ts';

const turbo: SpeedRun = { family: 'minimax-h3', speed: 'overdrive', steps: 8, sampler: 'euler', scheduler: 'simple', shiftVideo: 10, width: 1344, height: 768, frames: 158 };
test('small first steps follow the noise and the shape (same cases as overdrive.rs)', () => {
  for (const [steps, shift, count] of [[8, 10, 3], [6, 10, 2], [4, 10, 1], [8, 3, 1], [8, 2, 0]]) assert.equal(coarseSteps(steps, shift), count, `${steps} at ${shift}`);
  assert.deepEqual(smallCanvas(1344, 768), { width: 896, height: 512 });
  for (const [w, h] of [[832, 480], [768, 1344], [1920, 1088], [1024, 1024], [1280, 736]]) {
    const s = smallCanvas(w, h)!;
    assert.ok(s.width % 32 === 0 && s.height % 32 === 0 && Math.abs(s.width / s.height / (w / h) - 1) <= 0.01, `${w}x${h}`);
  }
  assert.equal(smallCanvas(96, 64), undefined);
});
test('a speed is used only where it was measured, and the plan says why not', () => {
  assert.deepEqual(speedPlan({ ...turbo, speed: undefined }), { sparse: false });
  assert.deepEqual(speedPlan({ ...turbo, speed: 'fast' }), { sparse: true });
  assert.deepEqual(speedPlan(turbo), { sparse: true, coarse: { width: 896, height: 512, steps: 3 } });
  assert.deepEqual(speedPlan({ ...turbo, speed: 'fast', steps: 30 }), { sparse: true, cache: true });
  assert.deepEqual(speedPlan({ ...turbo, steps: 30 }), { sparse: true, cache: true, leftOut: 'steps' });
  for (const change of [{ steps: 19 }, { dials: true }, { multiPass: true }, { cache: true }, { continuity: true }, { family: 'ltx-2', frames: 241 }]) assert.deepEqual(speedPlan({ ...turbo, speed: 'fast', steps: 30, ...change }), { sparse: true }, JSON.stringify(change));
  assert.deepEqual(['minimax-h3', 'ltx-2', 'ltx-2.5', 'wan', 'minimax-h3-hyperflow', 'sdxl'].map(f => speedOf(undefined, f)), ['fast', 'fast', 'fast', 'fast', '', '']);
  assert.equal(speedOf('', 'wan'), '');
  for (const [change, leftOut, sparse] of [
    [{ family: 'minimax-h3-hyperflow' }, 'family', false], [{ family: 'ltx-2' }, 'fastOnly', true], [{ family: 'wan', frames: 81 }, 'fastOnly', true], [{ width: 512, height: 512, frames: 90 }, 'tiny', false], [{ compile: true }, 'compile', false], [{ transition: true }, 'transition', false],
    [{ steps: 15 }, 'steps', true], [{ steps: 30, dials: true }, 'steps', true], [{ sampler: 'res_multistep' }, 'schedule', true], [{ shiftVideo: 1 }, 'schedule', true],
    [{ cache: true }, 'cache', true], [{ multiPass: true }, 'multiPass', true], [{ continuity: true }, 'continuity', true], [{ width: 96, height: 64, frames: 90000 }, 'size', true], [{ width: 832, height: 480, frames: 124 }, 'small', true],
  ] as const) assert.deepEqual(speedPlan({ ...turbo, ...change }), { sparse, leftOut }, leftOut);
});
test('a file made with Overdrive gives back its settings', () => {
  const plain = {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'h3.safetensors' } }, C: { class_type: 'CLIPLoader', inputs: { clip_name: 'q.safetensors' } },
    OD: { class_type: 'BlockSparseAttention', inputs: { model: ['1', 0], selection: 'sol-attn' } },
    D: { class_type: 'MiniMaxH3Director', inputs: { fl2va_model: ['OD', 0], prompt: 'walk', width: 1344, height: 768, duration: 5, frame_rate: 24, mode: 'T2VA', timeline_data: '{}' } },
    G: { class_type: 'MiniMaxH3DirectorGuide', inputs: { guide: ['D', 0], clip: ['C', 0] } },
    SS: { class_type: 'MiniMaxH3SigmaShift', inputs: { model: ['D', 5], shift_video: 10, shift_audio: 3 } },
    Z: { class_type: 'BasicScheduler', inputs: { model: ['SS', 0], scheduler: 'simple', steps: 8, denoise: 1 } },
    B: { class_type: 'BasicGuider', inputs: { model: ['SS', 0], conditioning: ['G', 0] } },
    N: { class_type: 'RandomNoise', inputs: { noise_seed: 77 } }, Q: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
    '5': { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['N', 0], guider: ['B', 0], sampler: ['Q', 0], sigmas: ['Z', 0], latent_image: ['G', 1] } },
  };
  const over = {
    ...plain,
    ODCD: { ...plain.D, inputs: { ...plain.D.inputs, width: 896, height: 512 } }, ODCG: { ...plain.G, inputs: { ...plain.G.inputs, guide: ['ODCD', 0] } },
    ODB: { ...plain.B, inputs: { ...plain.B.inputs, conditioning: ['ODCG', 0] } }, ODS: { class_type: 'SplitSigmas', inputs: { sigmas: ['Z', 0], step: 3 } },
    OD5: { class_type: 'SamplerCustomAdvanced', inputs: { ...plain['5'].inputs, guider: ['ODB', 0], sigmas: ['ODS', 0], latent_image: ['ODCG', 1] } },
    ODG: { class_type: 'DEAS_OverdriveGrow', inputs: { sample: ['OD5', 0], clean: ['OD5', 1], target: ['G', 1], sigmas: ['ODS', 0], rest: ['ODS', 1], seed: 78 } },
    ODN: { class_type: 'DisableNoise', inputs: {} },
    '5': { ...plain['5'], inputs: { ...plain['5'].inputs, noise: ['ODN', 0], sigmas: ['ODG', 1], latent_image: ['ODG', 0] } },
  };
  const back = withoutOverdrive(over) as typeof plain;
  assert.deepEqual({ ...back, OD: plain.OD }, plain);
  assert.equal(withoutOverdrive(plain), plain);
  const read = (graph: object) => generationSettings([['prompt', JSON.stringify(graph)]]);
  const s = read(over)!;
  assert.deepEqual([s.seed, s.steps, s.width, s.height, s.sampler], [77, 8, 1344, 768, 'euler']);
  assert.equal(s.video?.options?.speed, 'overdrive');
  assert.equal(read(plain)!.video?.options?.speed, 'fast');
});
