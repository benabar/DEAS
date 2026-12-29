import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { addScene, completeItem, lockMovieLine, manifestProblem, newMovie, reviseItem, setBrief, setSceneInputs, setShotModel, type MovieManifest } from './movieManifest';
import { applyPlan } from './movieStory';
import { BoundPromptRejected, rejectedBoundPatch, checkManualScenePrompt, editScenePrompt, forgeCanvas, forgedPatch, ltxForgeRequest, sceneBrief, sceneForgeJob, sceneForgeRequest, sceneWriter } from './movieForge';
import { boundContext, boundReady, shotHandoff, shotPrompt } from './movieSegments';

vi.mock('@tauri-apps/api/core', async original => ({ ...await original<typeof import('@tauri-apps/api/core')>(), invoke: vi.fn() }));
afterEach(() => { vi.mocked(invoke).mockReset(); });

const film = (): MovieManifest => {
  const m = applyPlan(setBrief(newMovie('f', 'F'), { story: 's' }), { lore: 'l', segments: [
    { title: 'A', prompt: 'Anna opens the door.', seconds: 5, continuous: false, dialogue: [], exit: 'the door is open' },
    { title: 'B', prompt: 'Anna steps through.', seconds: 4, continuous: true, dialogue: [{ speaker: 'Anna', line: 'Hello?', delivery: 'whisper' }] },
  ] });
  return { ...m, media: [{ path: '/in/anna.png', media: 'image', label: 'character-1', note: 'Anna, red coat' }, { path: '/in/hall.png', media: 'image', label: 'place', note: 'a dark hall' }, { path: '/elsewhere/x.png', media: 'image' }] };
};
const settings = { model: 'm', detail: 5, creativity: 'balanced', shots: 'Auto' as const, seePictures: false, canvas: { width: 1152, height: 672 }, inputRoot: '/in', outputRoot: '/out', toSrc: (p: string) => `asset://${p}` };

it('MiniMax H3 scenes are written by the Director, LTX scenes by the LTX writer; other families have no writer yet', () => {
  expect(sceneWriter('minimax-h3')).toBe('h3');
  expect([sceneWriter('ltx-2'), sceneWriter('ltx-2.5')]).toEqual(['ltx', 'ltx']);
  expect(sceneWriter('sdxl')).toBeNull();
});

it('the brief carries what happens, the seamless join from the previous end, the states and the spoken lines', () => {
  const m = film();
  expect(sceneBrief(m, m.items.find(i => i.id === 'seg-2')!)).toBe('Anna steps through.\nThis shot continues the previous shot seamlessly, in the same take, from: the door is open.\nAnna says: "Hello?" (whisper).');
});

it('references become the Director\'s labelled pictures with Cast cards from their notes; frames give the frame modes; no inputs is text-to-video', () => {
  let m = setSceneInputs(film(), 'seg-1', { refs: [
    { path: '/in/anna.png', media: 'image', mediaMode: 'video', second: 0, strength: 1, label: 'character-1', instructions: 'her coat' },
    { path: '/in/hall.png', media: 'image', mediaMode: 'video', second: 0, strength: 1, label: 'place' },
    { path: '/elsewhere/x.png', media: 'image', mediaMode: 'video', second: 0, strength: 1, label: 'style' },
  ] });
  const r = sceneForgeRequest(m, 'seg-1', settings);
  if ('blocked' in r) throw new Error(r.blocked);
  expect(r.request).toMatchObject({ mode: 'REF2VA', easy: true, duration: 5, cast: { 1: 'Anna, red coat', place: 'a dark hall' } });
  expect(r.request).not.toHaveProperty('output_canvas'); // H3 prompts carry no aspect ratio or resolution
  // A picture outside the input/output folders keeps its file, to be uploaded when the request is sent.
  expect(r.request.references.map(x => [x.path ?? x.local, x.easy_role, x.instructions])).toEqual([['anna.png', 'character-1', 'her coat'], ['hall.png', 'place', undefined], ['/elsewhere/x.png', 'style', undefined]]);
  // One motion survives the scene editor round trip and reaches the Forge request (it was rejected as an unknown key in 0.4.19).
  const motion = setSceneInputs(film(), 'seg-1', { refs: [{ path: '/in/spin.mp4', media: 'video', mediaMode: 'video', second: 0, strength: 1, videoRole: 'one_motion', who: [2], keep: 'the spin', trimStart: 1, trimEnd: 3, sourceDuration: 8 }] });
  const mr = sceneForgeRequest(motion, 'seg-1', settings);
  if ('blocked' in mr) throw new Error(mr.blocked);
  expect(mr.request.references).toEqual([expect.objectContaining({ kind: 'video', role: 'one_motion', who: [2], keep: 'the spin', duration_seconds: 2 })]);
  expect(() => setSceneInputs(film(), 'seg-1', { refs: [{ path: '/in/spin.mp4', media: 'video', mediaMode: 'video', second: 0, strength: 1, videoRole: 'dance' as 'motion' }] })).toThrow(/bad reference role/);
  m = setSceneInputs(film(), 'seg-1', { first: { path: '/out/start.png', media: 'image' } });
  const f = sceneForgeRequest(m, 'seg-1', settings);
  expect('request' in f && [f.request.mode, f.request.references[0].path, f.request.references[0].role]).toEqual(['I2VA', 'start.png [output]', 'keyframe']);
  const none = sceneForgeRequest(film(), 'seg-1', settings);
  expect('request' in none && [none.request.mode, none.request.references]).toEqual(['T2VA', []]);
  expect(sceneForgeRequest(film(), 'nope', settings)).toEqual({ blocked: 'noScene' });
  expect(forgeCanvas(undefined)).toEqual({ width: 1024, height: 768 });
});

it('a Prompt Forge prompt goes to Generate as it is; a planner text still gets its states and lines added', () => {
  const m = film();
  const b = m.items.find(i => i.id === 'seg-2')!;
  expect(shotPrompt(m, b)).toBe('Anna steps through. Anna says: "Hello?" (whisper).');
  expect(shotPrompt(m, { ...b, text: 'Forged.', forged: true })).toBe('Forged.');
  expect(completeItem(m, 'seg-1', { outputId: '/o.mp4' })).toBeTruthy();
});

it('an LTX scene goes to the LTX writer with its text, lines, pictures in time order and length; pictures only when it opens on one', async () => {
  const key = (path: string, second: number) => ({ path, media: 'image' as const, mediaMode: 'video' as const, second, strength: 1 });
  let m = setShotModel(film(), 'seg-2', 'ltx.safetensors', 'ltx-2.5');
  m = setSceneInputs(m, 'seg-2', { first: { path: '/in/hall.png', media: 'image' }, refs: [key('/elsewhere/k2.png', 3), key('/in/anna.png', 1.5)], last: { path: '/out/end.png', media: 'image' } });
  const see = { ...settings, seePictures: true, creativityStep: 7 };
  const r = ltxForgeRequest(m, 'seg-2', see);
  if ('blocked' in r) throw new Error(r.blocked);
  expect(r.request).toEqual({ model: 'm', write_for: 'LTX 2.3', detail: 5, creativity: 7, idea: ['Anna steps through.', 'Anna says: "Hello?" (whisper).',
    'It opens on a given picture: a dark hall', 'About 1.5 s in, it reaches a given picture: Anna, red coat', 'About 3 s in, it reaches a given picture.', 'It ends on a given picture.', 'It lasts 4 seconds.'].join('\n') });
  vi.mocked(invoke).mockImplementation(async (command, args) => command === 'native_input_upload' ? 'deas-inputs/k2.png' : { prompt: 'Anna steps into the hall.', saw_images: 0, args });
  const job = sceneForgeJob(m, 'seg-2', see);
  if ('blocked' in job) throw new Error(job.blocked);
  const out = await job.run('http://b', '/env', 'id');
  expect(out.simple_prompt).toBe('Anna steps into the hall.');
  expect(out.warnings).toEqual([expect.stringContaining('cannot read pictures')]);
  const sent = vi.mocked(invoke).mock.calls.find(c => c[0] === 'native_forge')![1] as { route: string; body: { images: string[] } };
  expect([sent.route, sent.body.images]).toEqual(['write', ['hall.png', 'anna.png', 'deas-inputs/k2.png', 'end.png [output]']]);
  // Without See pictures, or without an opening picture (the writer reads the first one as the opening), nothing is attached.
  const none = (x: MovieManifest, s = see) => { const q = ltxForgeRequest(x, 'seg-2', s); return 'pictures' in q && q.pictures.length; };
  expect(none(m, { ...see, seePictures: false })).toBe(0);
  expect(none(setSceneInputs(m, 'seg-2', { last: { path: '/out/end.png', media: 'image' } }))).toBe(0);
  expect(sceneForgeJob(m, 'nope', see)).toEqual({ blocked: 'noScene' });
  expect(ltxForgeRequest(m, 'seg-1', see)).toEqual({ blocked: 'noWriter' }); // an H3 scene stays with the Director
});

// Metadata order is intentionally unlike the permanent cast order, as in the actual Hotline project.
const boundFilm = (): MovieManifest => {
  const cast = [{ id: 'ben', name: 'Dr Stupalacci', refmods: ['identity-ben'] }, { id: 'elena', name: 'Elena', refmods: ['identity-elena'] }];
  const media: NonNullable<MovieManifest['media']> = [
    { path: '/in/elena.png', media: 'image', characterId: 'elena', label: 'character-1' },
    { path: '/in/elena-angle.png', media: 'image', characterId: 'elena', label: 'character-3' },
    { path: '/in/ben.png', media: 'image', characterId: 'ben', label: 'character-2' },
    { path: '/in/villa.png', media: 'image', label: 'place' },
    { path: '/in/ben.wav', media: 'audio', characterId: 'ben', sourceDuration: 5 },
    { path: '/in/elena.wav', media: 'audio', characterId: 'elena', sourceDuration: 6.45 },
  ];
  const film = { ...addScene(newMovie('bound-native', 'Hotel test'), 6), cast, media,
    identityRefmods: cast.map(character => ({ name: character.refmods[0], kinds: ['video'], description: '', strength: 1 })) };
  const scene = reviseItem(film, 'seg-1', { text: 'At the villa, Elena finds a lost key. Ben smiles.', activeCast: ['ben', 'elena'], dialogue: [
    { characterId: 'elena', speaker: 'Elena', line: 'That key is not mine.', language: 'English' },
    { characterId: 'ben', speaker: 'Dr Stupalacci', line: 'Luxury means misplacing it beautifully.', language: 'English' },
  ] });
  return setSceneInputs(scene, 'seg-1', { refs: media.map(file => ({ path: file.path, media: file.media, mediaMode: 'video', second: 0, strength: 1,
    ...(file.label ? { label: file.label } : {}), ...(file.media === 'audio' ? { trimStart: 0, trimEnd: file.sourceDuration } : {}),
  })) });
};

// A real-world H3-style answer with descriptive paragraphs/blank lines; not the canonical string produced by the compiler.
const nativeResponse = `subject_definitions:
<Subject 2> is Elena, with blonde waves and a dry smile; her face comes from <Picture 1> and <Picture 2>. <RefMod 2> is her identity reference.

<Subject 1> is Dr Stupalacci, wearing linen and dark glasses, from <Picture 3> and <RefMod 1>.

<Subject 3> is the resort villa pictured in <Picture 4>.
<Audio 1> lends its voice to <Subject 1> (S2).
<Audio 2> lends its voice to <Subject 2> (S1).

summary:
[reference generation] A quick villa comedy.

retention_analysis:
<Subject 1>: preserve facial likeness and wardrobe.
<Subject 2>: preserve facial likeness.
<Subject 3>: preserve the villa architecture.

 detailed_description:
Warm natural sunlight. Polished travel commercial.
[Shot 1] <Subject 2> (S1) says with dry amusement via <Audio 2>: <d>[English] That key is not mine.</d> She closes her lips. <Subject 1> listens silently. <Subject 1> (S2) says enthusiastically via <Audio 1>: <d>[English] Luxury means misplacing it beautifully.</d> He smiles with lips closed while <Subject 2> reacts silently.

overall_soundscape:
Gentle breeze and clear speech.

non_diegetic_music:
N/A`.replace('\n detailed_description:', '\ndetailed_description:');

it('bound native Forge uses one permanent cast mapping, not picker order, and keeps audio independent of speaker order', () => {
  const movie = boundFilm(), r = sceneForgeRequest(movie, 'seg-1', { ...settings, seePictures: true });
  if ('blocked' in r) throw new Error(r.blocked);
  expect(r.request.mode).toBe('REF2VA');
  expect(r.request.easy).toBe(false);
  expect(r.request.references.slice(0, 4).map(row => [row.path, row.role, row.easy_role, row.subject_group])).toEqual([
    ['elena.png', 'subject', 'character-2', 'B'], ['elena-angle.png', 'subject', 'character-2', 'B'],
    ['ben.png', 'subject', 'character-1', 'A'], ['villa.png', 'custom', 'place', undefined],
  ]);
  expect(r.request.references[4].instructions).toContain('<Subject 1>');
  expect(r.request.references[5].instructions).toContain('<Subject 2>');
  expect(r.request.references[4].instructions).not.toMatch(/\bS[12]\b/);
  expect(r.request.references[5].duration_seconds).toBe(6.45);
  expect(r.request.existing_definitions).toContain('<RefMod 2>');
  expect(r.request.existing_definitions).toMatch(/<Subject 3>.*<Picture 4>/);
  expect(r.request.brief).toContain('closes their lips');
  expect(r.request.brief).not.toContain('verbatim');
  expect(r.request.brief).toMatch(/<Subject 2> \(S1\)[\s\S]*<Subject 1> \(S2\)/);
});

it('a realistic native H3 response is approved once with locked definitions, then reaches Studio byte-for-byte without rendering', async () => {
  const film = boundFilm(), bound = boundContext(film, 'seg-1')!;
  vi.mocked(invoke).mockResolvedValue({ simple_prompt: nativeResponse, warnings: [] });
  const job = sceneForgeJob(film, 'seg-1', settings);
  if ('blocked' in job) throw new Error(job.detail ?? job.blocked);
  const out = await job.run('http://backend', '/env', 'native-h3-1');
  expect(vi.mocked(invoke).mock.calls.filter(c => c[0] === 'native_forge')).toHaveLength(1);
  expect(out.simple_prompt.split('summary:')[0].trim()).toBe(bound.take.prompt.split('summary:')[0].trim());
  expect(out.simple_prompt.slice(out.simple_prompt.indexOf('summary:'))).toBe(nativeResponse.slice(nativeResponse.indexOf('summary:')));
  const approved = reviseItem(film, 'seg-1', forgedPatch(film, 'seg-1', out.simple_prompt));
  const result = shotHandoff(approved, 'seg-1', { name: 'H3', path: '/models/h3.safetensors' }, false, p => p);
  if ('blocked' in result) throw new Error(result.detail ?? result.blocked);
  expect(result.handoff.positive).toBe(out.simple_prompt);
  expect(result.handoff.directorTakes![0]!.prompt).toBe(out.simple_prompt);
  expect(result.handoff.directorTakes![0]!.media).toEqual(bound.take.media);
  expect(result.handoff.run).toBe(false);
});


it('a new scene with cast members 1 and 3 never turns Testa into the absent Elena', async () => {
  const previous = boundFilm();
  const movie: MovieManifest = { ...previous, cast: [...previous.cast!, { id: 'testa', name: 'Testa', refmods: ['identity-testa'] }],
    media: [...previous.media!, { path: '/in/testa.png', media: 'image', characterId: 'testa', label: 'character-2' },
      { path: '/in/testa.wav', media: 'audio', characterId: 'testa', sourceDuration: 5 }],
    identityRefmods: [...previous.identityRefmods!, { name: 'identity-testa', kinds: ['video'], description: '', strength: 1 }] };
  const changed = reviseItem(movie, 'seg-1', { activeCast: ['ben', 'testa'], text: 'At the villa, Testa greets Ben.', dialogue: [
    { characterId: 'testa', speaker: 'Testa', line: 'Welcome to the resort.', language: 'English' },
    { characterId: 'ben', speaker: 'Dr Stupalacci', line: 'Awesome place!', language: 'English' },
  ] });
  const selected = ['/in/testa.png', '/in/ben.png', '/in/villa.png', '/in/ben.wav', '/in/testa.wav'];
  const placed = setSceneInputs(changed, 'seg-1', { refs: selected.map(path => {
    const file = movie.media!.find(file => file.path === path)!;
    return { path, media: file.media, mediaMode: 'video', second: 0, strength: 1, ...(file.label ? { label: file.label } : {}), ...(file.media === 'audio' ? { trimStart: 0, trimEnd: file.sourceDuration } : {}) };
  }) });
  const bound = boundContext(placed, 'seg-1')!;
  const r = sceneForgeRequest(placed, 'seg-1', settings);
  if ('blocked' in r) throw new Error(r.blocked);
  expect(r.request.references.slice(0, 3).map(ref => ref.easy_role)).toEqual(['character-3', 'character-1', 'place']);
  expect(r.request.references[3].instructions).toContain('<Subject 1>');
  expect(r.request.references[4].instructions).toContain('<Subject 3>');
  expect(r.request.existing_definitions).toMatch(/<Subject 3> is Testa[^\n]*<Picture 1>[^\n]*<RefMod 2>/);
  expect(r.request.existing_definitions).not.toContain('Elena');
  expect(r.request.brief).toMatch(/<Subject 3> \(S1\)[\s\S]*<Subject 1> \(S2\)/);
  vi.mocked(invoke).mockResolvedValue({ simple_prompt: bound.take.prompt, warnings: [] });
  const job = sceneForgeJob(placed, 'seg-1', settings);
  if ('blocked' in job) throw new Error(job.detail ?? job.blocked);
  const out = await job.run('http://backend', '/env', 'testa-test');
  const approved = reviseItem(placed, 'seg-1', forgedPatch(placed, 'seg-1', out.simple_prompt));
  const result = shotHandoff(approved, 'seg-1', { name: 'H3', path: '/models/h3.safetensors' }, false, p => p);
  if ('blocked' in result) throw new Error(result.detail ?? result.blocked);
  expect(result.handoff.positive).toBe(out.simple_prompt);
  expect(result.handoff.positive).not.toContain('Elena');
  expect(result.handoff.directorTakes![0]!.refmods.map(ref => ref.name)).toEqual(['identity-ben', 'identity-testa']);
  expect(result.handoff.run).toBe(false);
});

it('unavailable native Forge is not retried, does not approve the planner text and cannot prepare a bound scene', async () => {
  const movie = boundFilm(), scene = movie.items.find(item => item.id === 'seg-1')!;
  vi.mocked(invoke).mockRejectedValue(new Error('503 language model unavailable'));
  const job = sceneForgeJob(movie, 'seg-1', settings);
  if ('blocked' in job) throw new Error(job.detail ?? job.blocked);
  await expect(job.run('http://backend', '/env', 'unavailable')).rejects.toThrow('503');
  expect(vi.mocked(invoke).mock.calls.filter(c => c[0] === 'native_forge')).toHaveLength(1);
  expect(boundReady(movie, scene)).toBe(false);
  expect(shotHandoff(movie, 'seg-1', { name: 'H3', path: '/models/h3.safetensors' }, false, p => p)).toHaveProperty('blocked');
});


it('bound manual creative edits preserve the original brief, remain saveable and prepare without a Forge call', () => {
  const film = boundFilm(), before = film.items.find(scene => scene.id === 'seg-1')!;
  const approved = reviseItem(film, before.id, forgedPatch(film, before.id, nativeResponse));
  const previous = approved.items.find(scene => scene.id === before.id)!;
  const editedText = previous.text.replace('Warm natural sunlight.', 'Soft golden reflected light.');
  const typing = editScenePrompt(approved, before.id, editedText);
  expect(manifestProblem(typing)).toBeUndefined();
  expect(typing.items.find(scene => scene.id === before.id)).toMatchObject({ text: editedText, draft: before.text });
  expect(boundReady(typing, typing.items.find(scene => scene.id === before.id)!)).toBe(false);
  const local = checkManualScenePrompt(typing, before.id);
  const scene = local.items.find(scene => scene.id === before.id)!;
  expect(scene.text).toBe(editedText);
  expect(scene.draft).toBe(before.text);
  expect(boundReady(local, scene)).toBe(true);
  const handoff = shotHandoff(local, before.id, { name: 'H3', path: '/models/h3.safetensors' }, false, p => p);
  if ('blocked' in handoff) throw new Error(handoff.detail ?? handoff.blocked);
  expect(handoff.handoff.positive).toBe(editedText);
  expect(handoff.handoff.directorTakes![0]!.prompt).toBe(editedText);
  const stale = setSceneInputs(local, before.id, { ...scene.inputs, refs: scene.inputs!.refs!.map(ref =>
    ref.path.endsWith('ben.wav') ? {...ref, trimEnd: 4} : ref) });
  expect(checkManualScenePrompt(stale, before.id)).toBe(stale);
  expect(boundReady(stale, stale.items.find(item => item.id === before.id)!)).toBe(false);
  expect(shotHandoff(stale, before.id, { name: 'H3', path: '/models/h3.safetensors' }, false, p => p)).toHaveProperty('blocked');
  expect(vi.mocked(invoke)).not.toHaveBeenCalled();
});

it('bound manual prompts change only matching unlocked dialogue and retain invalid or unfinished text without a call', () => {
  const film = boundFilm(), approved = reviseItem(film, 'seg-1', forgedPatch(film, 'seg-1', nativeResponse));
  const text = approved.items.find(scene => scene.id === 'seg-1')!.text;
  const corrected = text.replace('That key is not mine.', 'That is not my key.');
  const updated = checkManualScenePrompt(editScenePrompt(approved, 'seg-1', corrected), 'seg-1');
  expect(updated.items.find(scene => scene.id === 'seg-1')!.dialogue![0].line).toBe('That is not my key.');
  expect(boundReady(updated, updated.items.find(scene => scene.id === 'seg-1')!)).toBe(true);
  const withLineIds = reviseItem(approved, 'seg-1', { dialogue: approved.items.find(i => i.id === 'seg-1')!.dialogue!.map((line, n) => ({...line, id: 'line-' + n})) });
  const locked = lockMovieLine(withLineIds, 'seg-1', 'line-0', true);
  const refused = checkManualScenePrompt(editScenePrompt(locked, 'seg-1', corrected), 'seg-1');
  expect(refused.items.find(scene => scene.id === 'seg-1')).toMatchObject({ text: corrected, directorIssue: expect.stringContaining('Unlock the dialogue') });
  expect(refused.items.find(scene => scene.id === 'seg-1')!.dialogue![0].line).toBe('That key is not mine.');
  const wrong = corrected.replace('<Subject 2> (S1)', '<Subject 1> (S1)');
  const invalid = checkManualScenePrompt(editScenePrompt(approved, 'seg-1', wrong), 'seg-1');
  expect(invalid.items.find(scene => scene.id === 'seg-1')).toMatchObject({ text: wrong, directorIssue: expect.any(String) });
  expect(invalid.items.find(scene => scene.id === 'seg-1')!.dialogue![0].line).toBe('That key is not mine.');
  expect(boundReady(invalid, invalid.items.find(scene => scene.id === 'seg-1')!)).toBe(false);
  const incomplete = text.replace('summary:', 'unfinished:');
  const held = checkManualScenePrompt(editScenePrompt(approved, 'seg-1', incomplete), 'seg-1');
  expect(held.items.find(scene => scene.id === 'seg-1')).toMatchObject({ text: incomplete, directorIssue: expect.any(String) });
  const brief = checkManualScenePrompt(editScenePrompt(invalid, 'seg-1', 'The couple finds their room.'), 'seg-1');
  expect(brief.items.find(scene => scene.id === 'seg-1')).toMatchObject({ text: 'The couple finds their room.', forged: undefined, draft: undefined, forgedFrom: undefined, directorIssue: undefined });
  expect(sceneForgeRequest(brief, 'seg-1', settings)).toHaveProperty('request');
  expect(vi.mocked(invoke)).not.toHaveBeenCalled();
});


it('a paid native response refused only by the local checker is kept for editing, never sealed or automatically rewritten', async () => {
  const film = boundFilm(), scene = film.items.find(item => item.id === 'seg-1')!;
  const raw = nativeResponse.replace('That key is not mine.', 'That is a changed line.');
  vi.mocked(invoke).mockResolvedValue({ simple_prompt: raw, warnings: [] });
  const job = sceneForgeJob(film, scene.id, settings);
  if ('blocked' in job) throw new Error(job.detail ?? job.blocked);
  let refusal: BoundPromptRejected | undefined;
  try { await job.run('http://backend', '/env', 'native-rejected'); }
  catch (error) { if (error instanceof BoundPromptRejected) refusal = error; else throw error; }
  expect(refusal?.prompt).toBe(raw);
  const held = reviseItem(film, scene.id, rejectedBoundPatch(scene, refusal!, refusal!.message));
  expect(held.items.find(item => item.id === scene.id)).toMatchObject({ text: raw, draft: scene.text, directorIssue: expect.any(String) });
  expect(manifestProblem(held)).toBeUndefined();
  expect(checkManualScenePrompt(held, scene.id)).toBe(held);
  expect(boundReady(held, held.items.find(item => item.id === scene.id)!)).toBe(false);
  expect(shotHandoff(held, scene.id, { name: 'H3', path: '/models/h3.safetensors' }, false, p => p)).toHaveProperty('blocked');
  const fixed = checkManualScenePrompt(editScenePrompt(held, scene.id, nativeResponse), scene.id);
  expect(boundReady(fixed, fixed.items.find(item => item.id === scene.id)!)).toBe(true);
  expect(vi.mocked(invoke).mock.calls.filter(c => c[0] === 'native_forge')).toHaveLength(1);
});
