import { describe, expect, it } from 'vitest';
import { addMedia, addScene, editItem, newMovie, setMusicFile, type MovieManifest } from './movieManifest';
import { guideNeeds, guideStage, mayApply, movieKind, nextGuideAction, planReady, type GuideEnv, type GuideRun, type GuideState } from './movieGuide';

const env: GuideEnv = { videoModel: true, planner: true, forge: '', reader: true };
const blank = () => newMovie('m1', '');
const told = (m: MovieManifest = blank()) => editItem(m, 'brief', 'A fox runs.');
const scenes = (n: number, text = '') => { let m = told(); for (let k = 0; k < n; k++) { m = addScene(m, 5); if (text) m = editItem(m, `seg-${k + 1}`, text); } return m; };
const made = (m: MovieManifest, ids: string[], state: 'done' | 'failed' = 'done'): MovieManifest => ({ ...m, items: m.items.map(i => ids.includes(i.id) ? { ...i, state } : i) });
const needs = (m: MovieManifest, kind: 'film' | 'song' | 'media', e = env) => Object.fromEntries(guideNeeds(m, kind, e).map(x => [x.key, x.state]));

describe('what is asked for', () => {
  it('asks what to make only for an empty movie, and knows older movies by what they hold', () => {
    expect(movieKind(blank())).toBeUndefined();
    expect(movieKind(blank(), 'song')).toBe('song');
    expect(movieKind(told())).toBe('film');
    expect(movieKind(addMedia(blank(), [{ path: '/a.png', media: 'image' }]))).toBe('media');
    expect(movieKind(addMedia(told(), [{ path: '/a.png', media: 'image' }]))).toBe('film');
  });
  it('names what is missing per kind', () => {
    expect(needs(blank(), 'film')).toEqual({ story: 'need', media: 'hint', video: 'ok', planner: 'ok' });
    expect(needs(told(), 'film').story).toBe('ok');
    expect(needs(blank(), 'media')).toMatchObject({ media: 'need', story: 'need' });
    expect(needs(blank(), 'song')).toEqual({ song: 'need', singer: 'need', story: 'hint', video: 'ok', planner: 'ok' });
    const song = setMusicFile(addMedia(blank(), [{ path: '/mia.png', media: 'image' }]), '/s.mp3');
    expect(needs(song, 'song')).toMatchObject({ song: 'ok', singer: 'ok', lyrics: 'ok', story: 'hint' });
    // Nothing can read the lyrics: the story is what the scenes are written from.
    expect(needs(song, 'song', { ...env, reader: false })).toMatchObject({ lyrics: 'hint', story: 'need' });
    expect(needs(told(), 'film', { ...env, videoModel: undefined, planner: false, forge: '' })).toMatchObject({ video: 'wait', planner: 'need' });
    // Scenes written by hand need no planner; without Prompt Forge DEAS uses its own layout.
    expect(needs(scenes(1, 'x'), 'film', { ...env, planner: false }).planner).toBe('hint');
    expect(needs(told(), 'film', { ...env, forge: 'why' }).forge).toBe('hint');
    // FFmpeg is only mentioned where it is missing.
    expect([needs(told(), 'film').ffmpeg, needs(told(), 'film', { ...env, ffmpeg: true }).ffmpeg, needs(told(), 'film', { ...env, ffmpeg: false }).ffmpeg]).toEqual([undefined, undefined, 'need']);
  });
});

it('opens the step the movie stands at', () => {
  const at = (m: MovieManifest, o: Partial<Parameters<typeof guideStage>[1]> = {}) => guideStage(m, { making: false, planning: false, plan: {}, film: false, ...o });
  expect(at(told())).toBe('idea');
  expect(at(told(), { planning: true })).toBe('plan');
  expect(at(scenes(2, 'x'))).toBe('plan');
  expect(at(scenes(2, 'x'), { making: true })).toBe('scenes');
  expect(at(made(scenes(2, 'x'), ['seg-1']))).toBe('scenes');
  expect(at(made(scenes(2, 'x'), ['seg-1', 'seg-2']), { film: true })).toBe('film');
  expect(at(scenes(1, 'x'), { film: true, plan: { check: 'plan' } })).toBe('plan');
});

describe('the one-button run', () => {
  const state = (o: Partial<GuideState> = {}): GuideState => ({ kind: 'film', plan: {}, step: { kind: 'blocked', why: 'noScenes' }, describe: false, ...o });
  const run = (goal: GuideRun['goal'], done: GuideRun['done'] = {}): GuideRun => ({ goal, done });
  it('goes from the idea to the plan, and on to the film only when that was asked for', () => {
    expect(nextGuideAction(told(), run('plan'), state({ describe: true }))).toBe('describe');
    expect(nextGuideAction(told(), run('plan', { describe: 1 }), state({ describe: true }))).toBe('plan');
    const job = { failed: 0, written: 0, waits: false };
    expect(nextGuideAction(told(), run('plan', { plan: 1 }), state({ plan: { job } }))).toBe('write');
    expect(nextGuideAction(told(), run('plan', { plan: 1, write: 1 }), state({ plan: { check: 'plan' } }))).toBe('apply');
    expect(nextGuideAction(scenes(2, 'x'), run('plan', { plan: 1 }), state())).toBe('ready');
    expect(nextGuideAction(scenes(2, 'x'), run('film', { plan: 1 }), state({ step: { kind: 'scene', id: 'seg-1', chain: false } }))).toBe('film');
  });
  it('cuts a song before the scenes are planned', () => {
    expect(nextGuideAction(blank(), run('plan'), state({ kind: 'song' }))).toBe('song');
    expect(nextGuideAction(blank(), run('plan', { song: 1 }), state({ kind: 'song' }))).toBe('stuck');
  });
  it('stops instead of trying the same thing again', () => {
    const job = { failed: 1, written: 2, waits: false };
    expect(nextGuideAction(told(), run('plan', { plan: 1 }), state())).toBe('stuck');
    expect(nextGuideAction(told(), run('plan', { plan: 1 }), state({ plan: { check: 'unusable' } }))).toBe('stuck');
    expect(nextGuideAction(told(), run('plan'), state({ plan: { check: 'unusable' } }))).toBe('plan');
    expect(nextGuideAction(told(), run('plan', { write: 1 }), state({ plan: { job } }))).toBe('write');
    expect(nextGuideAction(told(), run('plan', { write: 2 }), state({ plan: { job } }))).toBe('stuck');
  });
  it('tries a failed scene once more', () => {
    const m = made(scenes(2, 'x'), ['seg-1'], 'failed'), step = { kind: 'blocked', why: 'failed', id: 'seg-1' } as const;
    expect(nextGuideAction(m, run('film'), state({ step }))).toBe('retry');
    expect(nextGuideAction(m, run('film', { retry: 1 }), state({ step }))).toBe('stuck');
  });
  it('never replaces scenes of the user without asking', () => {
    expect([mayApply(told()), mayApply(scenes(2)), mayApply(scenes(2, 'mine')), mayApply(made(scenes(1), ['seg-1']))]).toEqual([true, true, false, false]);
    expect(nextGuideAction(editItem(scenes(2), 'seg-1', 'mine'), run('film', { plan: 1, write: 1 }), state({ plan: { check: 'plan' } }))).toBe('ask');
    expect(nextGuideAction(told(), run('film'), state({ plan: { job: { failed: 0, written: 1, waits: true } } }))).toBe('ask');
    expect([planReady(scenes(0)), planReady(editItem(scenes(2), 'seg-1', 'x')), planReady(scenes(2, 'x'))]).toEqual([false, false, true]);
  });
});
