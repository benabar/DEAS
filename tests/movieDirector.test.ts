import assert from 'node:assert/strict';
import test from 'node:test';
import { addScene, lockMovieLine, manifestProblem, newMovie, reviseItem, setSceneInputs } from '../src/lib/movieManifest.ts';
import { chainHandoff, chainOf } from '../src/lib/movieChainRun.ts';
import { shotHandoff } from '../src/lib/movieSegments.ts';
import { applyPlan } from '../src/lib/movieStory.ts';

const model = { name: 'h3.safetensors', path: '/models/h3.safetensors' };
const make = () => {
  const film = addScene(addScene(newMovie('director', 'Meeting'), 5), 4);
  const a = { id: 'mara', name: 'Mara', refmods: ['mara-identity'] }, b = { id: 'theo', name: 'Théo' };
  const media = [
    { path: '/fixture/mara.png', media: 'image' as const, characterId: a.id },
    { path: '/fixture/mara.wav', media: 'audio' as const, characterId: a.id },
    { path: '/fixture/theo.wav', media: 'audio' as const, characterId: b.id },
  ];
  let movie = { ...film, cast: [a, b], media: [...media, { path: '/fixture/street.png', media: 'image' as const, everywhere: true as const }],
    refmods: [{ name: 'mara-identity', description: 'Mara', kinds: ['image'], strength: 1 }] };
  for (const [index, id] of ['seg-1', 'seg-2'].entries()) {
    const lines = [
      { id: 'm', characterId: a.id, speaker: 'Mara', line: 'On y va ?', language: 'French' },
      { id: 't', characterId: b.id, speaker: 'Théo', line: 'Oui.', language: 'French' },
    ];
    const next = reviseItem(movie, id, { scripted: true, text: 'They meet at a station.', continuous: index > 0, dialogue: index ? lines.reverse() : lines });
    movie = setSceneInputs(next, id, { refs: media.map(m => ({ path: m.path, media: m.media, mediaMode: 'video', second: 0, strength: 1,
      ...(m.media === 'audio' ? { trimStart: 0, trimEnd: 3 } : {}) })) }) as typeof movie;
  }
  return movie;
};

test('compiled raccord steps preserve physical lanes and renumber S1/S2 by first utterance', () => {
  const film = make();
  assert.equal(manifestProblem(film), undefined);
  const c = chainOf(film, 'seg-1')!;
  const result = chainHandoff(film, c.chain, c.index, model, true, path => path);
  assert.ok('handoff' in result, JSON.stringify(result));
  const [first, second] = result.handoff.directorTakes!;
  assert.deepEqual(first?.media, second?.media);
  assert.deepEqual(first?.refmods, second?.refmods);
  assert.match(first!.prompt, /<Audio 1> lends its timbre to <Subject 1> \(S1\)/);
  assert.match(second!.prompt, /<Audio 1> lends its timbre to <Subject 1> \(S2\)/);
  assert.match(second!.prompt, /<Picture 1> and <RefMod 1>/);
  assert.match(second!.prompt, /<d>\[French\] Oui\.<\/d>.*<d>\[French\] On y va \?<\/d>/);
});

test('changing reference order renumbers the lanes without changing identity or speech IDs', () => {
  const film = make();
  const inputs = film.items.find(item => item.id === 'seg-1')!.inputs!;
  const changed = setSceneInputs(film, 'seg-1', { ...inputs, refs: [...inputs.refs!].reverse() });
  const result = shotHandoff(changed, 'seg-1', model, true, path => path);
  assert.ok('handoff' in result, JSON.stringify(result));
  const take = result.handoff.directorTakes![0]!;
  assert.deepEqual(take.media.map(({ path, slot }) => [path, slot]), [
    ['/fixture/theo.wav', 0], ['/fixture/mara.wav', 1], ['/fixture/mara.png', 0],
  ]);
  assert.match(take.prompt, /<Audio 2> lends its timbre to <Subject 1> \(S1\)/);
  assert.match(take.prompt, /<Audio 1> lends its timbre to <Subject 2> \(S2\)/);
});

test('plan replacement neither rewrites locked lines nor places extra media in an authored scene', () => {
  const movie = lockMovieLine(make(), 'seg-1', 'm', true);
  const old = movie.items.find(item => item.id === 'seg-1')!;
  const plan = { lore: 'Other story', segments: [{ title: 'Replace', prompt: 'Changed', seconds: 5, continuous: false, dialogue: [] }] };
  const after = applyPlan(movie, plan, { rewriteMade: true, replan: true, rePlaceMine: true });
  assert.deepEqual(after.items.find(item => item.id === 'seg-1'), old);
  assert.throws(() => reviseItem(after, 'seg-1', { dialogue: [] }), /Unlock the dialogue/);
  const unlocked = lockMovieLine(after, 'seg-1', 'm', false);
  assert.doesNotThrow(() => reviseItem(unlocked, 'seg-1', { dialogue: [] }));
});

test('unknown voices and injected Director labels are blocked, legacy scenes still prepare', () => {
  const film = make(), bad = { ...film, media: film.media.map(file => file.path.endsWith('theo.wav') ? { ...file, characterId: undefined } : file) };
  assert.match(JSON.stringify(shotHandoff(bad, 'seg-1', model, true, path => path)), /Associate each voice file/);
  assert.match(JSON.stringify(shotHandoff(reviseItem(film, 'seg-1', { text: 'Use <Picture 8>.' }), 'seg-1', model, true, path => path)), /Remove technical labels/);
  const legacy = addScene(newMovie('legacy', 'Legacy'), 5);
  const handover = shotHandoff(legacy, 'seg-1', model, false, path => path);
  assert.ok('handoff' in handover);
  assert.equal(handover.handoff.directorTakes, undefined);
});
