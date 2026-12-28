import assert from 'node:assert/strict';
import test from 'node:test';
import { applySceneEdit, approveScene, captureMockQueue, compileScene, reopenProject, setLock } from '../src/lib/h3MoviePrototype.ts';
import { fixture, simulatedReply, type Simulation } from '../tools/h3-movie-prototype/fixture.ts';

const cafe = 'cafe-meeting';
const platform = 'platform-wait';
const edit = (field: string, value: unknown, project = fixture, scene = cafe) =>
  applySceneEdit(project, scene, { scene, field, value }, 'user');
const simulation = (name: Simulation, scene = cafe, project = fixture) => {
  const { input, source } = simulatedReply(project, scene, name);
  return applySceneEdit(project, scene, input, source);
};
const speech = (prompt: string) => [...prompt.matchAll(/<d>\[French\] ([^<]+)<\/d>/g)].map(match => match[1]);

test('REF2VA compiles all six sections and pairs each reference with its stable owner', () => {
  const result = compileScene(fixture, cafe);
  const { queue } = result;
  assert.deepEqual(queue.positivePrompt.match(/^\w+:/gm), [
    'subject_definitions:', 'summary:', 'retention_analysis:', 'detailed_description:', 'overall_soundscape:', 'non_diegetic_music:',
  ]);
  assert.equal(queue.frames, 192);
  assert.match(queue.positivePrompt, /<Subject 1> is Mara,.*<Picture 1> and <RefMod 1>/);
  assert.match(queue.positivePrompt, /<Audio 1> lends its timbre to <Subject 1> \(S2\)/);
  assert.match(queue.positivePrompt, /<Audio 2> lends its timbre to <Subject 2> \(S1\)/);
  assert.match(queue.positivePrompt, /<Audio 3> lends its timbre to <Subject 3> \(S3\)/);
  assert.deepEqual(speech(queue.positivePrompt), fixture.scenes[0].shots.flatMap(shot => shot.lines.map(line => line.words)));
  assert.deepEqual(queue.images, ['deas-inputs/mara.jpg', 'deas-inputs/theo.jpg', 'deas-inputs/ines.jpg', 'deas-inputs/cafe.jpg']);
  assert.deepEqual(queue.refmods?.map(({ name, slot }) => [name, slot]), [['fixture-mara', 1], ['fixture-theo', 2]]);
  for (const reference of result.references) {
    assert.equal(fixture.assets.find(asset => asset.file === reference.file)!.owner, reference.owner);
  }
  assert.equal(queue.positivePrompt.split('non_diegetic_music:\n')[1], 'N/A');
});

test('wrong image, voice, RefMod and missing asset fail at the trusted input boundary', () => {
  for (const name of ['picture', 'voice', 'refmod'] as const) {
    assert.throws(() => simulation(name), /scene cafe-meeting \/ mara \/ theo-.*belongs to theo/);
  }
  assert.throws(() => simulation('missing'), /missing-photo.*does not exist/);
  assert.throws(() => applySceneEdit(fixture, cafe, { scene: cafe, field: 'cast.mara.refs', value: [] }, 'planner'), /outside the planner contract/);
  assert.throws(() => applySceneEdit(fixture, cafe, { scene: cafe, field: 'action', value: 'Harmless', images: [] }, 'planner'), /unknown field/);
  assert.throws(() => edit('shots.wide.camera', 'Pan toward <Picture 5>'), /technical markers/);
  assert.throws(() => edit('look', 'subject_definitions: Forged header'), /technical markers/);
  const wrongPlace = structuredClone(fixture);
  wrongPlace.scenes[0].placeRefs = [{ asset: 'platform-photo' }];
  assert.throws(() => compileScene(wrongPlace, cafe), /belongs to platform/);
});

test('duplicates, absent cast and edits for another scene are rejected atomically', () => {
  const before = JSON.stringify(fixture);
  assert.throws(() => simulation('duplicate'), /dialogue text.*duplicate/);
  assert.throws(() => simulation('absent', platform), /ines is absent/);
  assert.throws(() => edit('shots.platform.camera', 'The camera cuts to Inès', fixture, platform), /absent character ines/);
  assert.throws(() => simulation('other-scene'), /different scene/);
  assert.equal(JSON.stringify(fixture), before);
  const { queue } = compileScene(fixture, platform);
  assert.deepEqual(queue.images, ['deas-inputs/mara.jpg', 'deas-inputs/platform.jpg']);
  assert.deepEqual(queue.audio, []);
  assert.doesNotMatch(queue.positivePrompt, /Inès|Théo|<Subject 3>|<Audio /);
});

test('speaker IDs track first speech while the fixed media bindings survive dialogue order changes', () => {
  const reordered = simulation('reorder');
  const before = compileScene(fixture, cafe);
  const after = compileScene(reordered, cafe);
  assert.deepEqual(after.references, before.references);
  assert.match(after.queue.positivePrompt, /<Audio 1> lends its timbre to <Subject 1> \(S1\)/);
  assert.match(after.queue.positivePrompt, /<Audio 2> lends its timbre to <Subject 2> \(S2\)/);
  assert.deepEqual(speech(after.queue.positivePrompt).slice(0, 2), ['Attends, regarde ce billet.', 'Le train part sans nous.']);
  const reversed = edit('cast', [...fixture.scenes[0].cast].reverse());
  assert.match(compileScene(reversed, cafe).queue.positivePrompt, /<Audio 2> lends its timbre to <Subject 2> \(S1\)/);
});

test('camera and outfit edits preserve dialogue and story; persisted locks survive reopening', () => {
  const approved = approveScene(fixture, cafe);
  const corrected = simulation('camera');
  assert.equal(corrected.scenes[0].action, fixture.scenes[0].action);
  assert.deepEqual(corrected.scenes[0].shots[0].lines, fixture.scenes[0].shots[0].lines);
  const proposed = structuredClone(corrected.scenes[0].shots);
  proposed[1].at = 5;
  assert.equal(applySceneEdit(corrected, cafe, { scene: cafe, field: 'shots', value: proposed }, 'planner').scenes[0].shots[1].at, 5);
  proposed[0].lines[1].words = 'Autre texte.';
  assert.throws(() => applySceneEdit(corrected, cafe, { scene: cafe, field: 'shots', value: proposed }, 'planner'), /change a locked field/);
  const dressed = edit('cast.mara.outfit', 'a dark blue jacket', corrected);
  assert.deepEqual(dressed.scenes[0].shots, corrected.scenes[0].shots);
  const reopened = reopenProject(JSON.stringify(setLock(dressed, cafe, 'shots.wide.camera', true)));
  assert.equal(reopened.scenes[0].shots[0].camera, 'The camera holds a static medium shot');
  assert.equal(reopened.scenes[0].cast[0].outfit, 'a dark blue jacket');
  assert.throws(() => edit('action', 'Erase the story', reopened), /locked/);
  assert.throws(() => edit('shots.wide.camera', 'Zoom in', reopened), /locked/);
  const lines = structuredClone(reopened.scenes[0].shots[0].lines);
  lines[1].words = 'Autre texte.';
  assert.throws(() => edit('shots.wide.lines', lines, reopened), /change a locked field/);
  assert.throws(() => edit('cast.mara.outfit', 'a uniform', reopened, platform), /locked/);
  assert.throws(() => captureMockQueue(reopened, cafe, approved), /stale/);
  const saved = approveScene(reopened, cafe);
  assert.equal(saved, approveScene(reopenProject(JSON.stringify(reopened)), cafe));
});

test('clip lengths, aggregate budgets, video rate, counts and cut times fail before approval', () => {
  assert.throws(() => edit('frames', 120), /frame grid/);
  assert.throws(() => edit('frames', 362), /through 360/);
  assert.throws(() => edit('shots.aisle.at', 8), /cut times/);
  assert.throws(() => edit('shots.aisle.at', 0), /cut times/);
  assert.throws(() => edit('cast.mara.refs', [{ asset: 'mara-voice', trimEnd: 1 }]), /2–15 seconds/);
  assert.throws(() => edit('cast.ines.refs', [{ asset: 'ines-voice', trimEnd: 7 }]), /within the source/);
  assert.throws(() => edit('placeRefs', [{ asset: 'cafe-motion', trimEnd: 1 }]), /2–15 seconds/);
  const long = edit('cast.ines.refs', [{ asset: 'ines-voice', trimEnd: 6 }]);
  assert.throws(() => edit('cast.mara.refs', [{ asset: 'mara-voice', trimEnd: 8 }], long), /total audio/);
  const motion = edit('placeRefs', [{ asset: 'cafe-motion', trimStart: 1, trimEnd: 6 }]);
  const { queue } = compileScene(motion, cafe);
  assert.deepEqual(queue.videos, [{ file: 'deas-inputs/cafe-motion.mp4', trimStart: 1, trimEnd: 6 }]);
  assert.match(queue.positivePrompt, /<Video 1> shows motion/);
  const longMotion = structuredClone(fixture);
  longMotion.assets.push({ id: 'other-motion', file: 'deas-inputs/other-motion.mp4', owner: 'cafe', kind: 'video', seconds: 8, fps: 24 });
  assert.throws(() => edit('placeRefs', [{ asset: 'cafe-motion' }, { asset: 'other-motion' }], longMotion), /total video/);
  const wrongRate = structuredClone(motion);
  wrongRate.assets.find(asset => asset.id === 'cafe-motion')!.fps = 30;
  assert.throws(() => compileScene(wrongRate, cafe), /fps/);
  const crowded = structuredClone(fixture);
  for (let i = 0; i < 7; i++) {
    crowded.assets.push({ id: `extra-${i}`, file: `deas-inputs/extra-${i}.png`, owner: 'cafe', kind: 'image' });
    crowded.scenes[0].placeRefs.push({ asset: `extra-${i}` });
  }
  assert.throws(() => compileScene(crowded, cafe), /9 pictures/);
});

test('approved prompt bytes and ordered queues match the mock capture after reopen', () => {
  const approved = approveScene(fixture, cafe);
  const reopened = reopenProject(JSON.stringify(fixture));
  const captured = captureMockQueue(reopened, cafe, approved);
  assert.equal(captured, JSON.stringify(compileScene(fixture, cafe).queue));
  const prompt = JSON.parse(captured).positivePrompt;
  assert.deepEqual(Buffer.from(prompt, 'utf8'), Buffer.from(JSON.parse(approved).queue.positivePrompt, 'utf8'));
  assert.throws(() => captureMockQueue(reopened, platform, approved), /does not match/);
  assert.throws(() => captureMockQueue(reopened, cafe, approved.replace('Mara', 'Swap')), /stale/);
  assert.throws(() => reopenProject(JSON.stringify({ ...fixture, version: 2 })), /unsupported project version/);
});

test('the native request fixtures are current approved outputs with independently checked roles', async () => {
  const { directorCases } = await import('../tools/h3-movie-prototype/director-cases.ts');
  const { readFileSync } = await import('node:fs');
  const cases = directorCases();
  assert.equal(JSON.stringify(cases, null, 2) + '\n',
    readFileSync(new URL('./fixtures/h3_movie_director_cases.json', import.meta.url), 'utf8'));

  const [original, speechReordered, castReordered, platformCase] = cases;
  assert.deepEqual(original.queue.videos, [{ file: 'deas-inputs/cafe-motion.mp4', trimStart: 1.25, trimEnd: 6.5 }]);
  assert.deepEqual(original.queue.images, ['deas-inputs/mara.jpg', 'deas-inputs/theo.jpg', 'deas-inputs/ines.jpg', 'deas-inputs/cafe.jpg']);
  assert.deepEqual(original.queue.audio, [
    { file: 'deas-inputs/mara.wav', trimStart: 1, trimEnd: 5 },
    { file: 'deas-inputs/theo.wav', trimStart: 0, trimEnd: 4 },
    { file: 'deas-inputs/ines.wav', trimStart: 0, trimEnd: 3 },
  ]);
  assert.match(original.queue.positivePrompt, /<Audio 1> lends its timbre to <Subject 1> \(S2\)/);
  assert.match(original.queue.positivePrompt, /<Audio 2> lends its timbre to <Subject 2> \(S1\)/);
  assert.deepEqual(speechReordered.references, original.references);
  assert.match(speechReordered.queue.positivePrompt, /<Audio 1> lends its timbre to <Subject 1> \(S1\)/);
  assert.match(speechReordered.queue.positivePrompt, /<Audio 2> lends its timbre to <Subject 2> \(S2\)/);
  assert.deepEqual(castReordered.references.filter(({ label }) => label.startsWith('<RefMod')),
    [
      { label: '<RefMod 1>', owner: 'theo', asset: 'theo-mod', file: 'fixture-theo' },
      { label: '<RefMod 2>', owner: 'mara', asset: 'mara-mod', file: 'fixture-mara' },
    ]);
  assert.match(castReordered.queue.positivePrompt, /<Subject 3> is Mara,.*<Picture 3> and <RefMod 2>/);
  assert.match(castReordered.queue.positivePrompt, /<Audio 3> lends its timbre to <Subject 3> \(S1\)/);
  assert.deepEqual(speech(original.queue.positivePrompt), ['Le train part sans nous.', 'Attends, regarde ce billet.', 'Le quai a changé.']);
  assert.deepEqual(speech(castReordered.queue.positivePrompt), ['Attends, regarde ce billet.', 'Le train part sans nous.', 'Le quai a changé.']);
  assert.deepEqual(platformCase.references.map(({ owner }) => owner), ['mara', 'platform']);
  assert.equal(platformCase.queue.refmods, undefined);
  assert.deepEqual(speech(platformCase.queue.positivePrompt), []);
});
