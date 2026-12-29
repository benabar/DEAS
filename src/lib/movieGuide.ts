import { boundReady } from './movieSegments';
import { songMode, type MovieManifest } from './movieManifest';
import { parseTimed, plainLines } from './movieSong';
import type { MovieStep } from './movieRun';

/** What the user said they want to make; it only decides what is asked for and in which order, never what a movie can hold. */
export type MovieKind = 'film' | 'song' | 'media';
export const MOVIE_KINDS: readonly MovieKind[] = ['film', 'song', 'media'];
export type GuideStep = 'idea' | 'plan' | 'scenes' | 'film';
export const GUIDE_STEPS: readonly GuideStep[] = ['idea', 'plan', 'scenes', 'film'];

const scenesOf = (m: MovieManifest) => m.items.filter(i => i.kind === 'segment');
const storyText = (m: MovieManifest) => m.items.find(i => i.id === 'brief')?.text.trim() ?? '';
const musicOf = (m: MovieManifest) => m.items.find(i => i.kind === 'music');

/** The kind of a movie: what was chosen, else what it already holds; undefined for an empty one nobody chose anything for. */
export function movieKind(m: MovieManifest, chosen?: MovieKind): MovieKind | undefined {
  if (songMode(m)) return 'song';
  if (chosen) return chosen;
  if (storyText(m) || scenesOf(m).length) return 'film';
  if (m.media?.length) return 'media';
  return m.title.trim() || musicOf(m)?.file ? 'film' : undefined;
}

export interface GuideEnv {
  /** Installed video models are known and there is one; undefined while they are still being looked up. */
  videoModel?: boolean;
  /** The same for the language model that plans. */
  planner?: boolean;
  /** Why Prompt Forge cannot write the prompts now ('' = it can). DEAS's own layout is used then. */
  forge: string;
  /** FFmpeg is on this PC (undefined = not known yet, nothing is said then). It times and cuts a song and joins the film. */
  ffmpeg?: boolean;
  /** The models that read lyrics from a song are installed (undefined = not known yet). */
  reader?: boolean;
}
export type NeedKey = 'story' | 'song' | 'lyrics' | 'singer' | 'media' | 'video' | 'planner' | 'forge' | 'ffmpeg';
/** `need`: missing and required; `hint`: missing, but the film can be made without it. */
export interface GuideNeed { key: NeedKey; state: 'ok' | 'need' | 'hint' | 'wait' }

/** Everything the first step needs, in the order it is asked for: what is there, what is missing and what would only help. */
export function guideNeeds(m: MovieManifest, kind: MovieKind, env: GuideEnv): GuideNeed[] {
  const music = musicOf(m), story = !!storyText(m), written = scenesOf(m).some(g => g.text.trim());
  const words = !!plainLines(music?.timed).length, times = !!parseTimed(music?.timed).length;
  const seen = (m.media ?? []).some(x => x.media === 'image' || x.media === 'video') || !!m.refmods?.some(r => !r.kinds?.length || r.kinds.some(k => k !== 'audio'));
  const is = (ok: boolean, otherwise: GuideNeed['state'] = 'need'): GuideNeed['state'] => ok ? 'ok' : otherwise;
  const known = (ok: boolean | undefined, otherwise: GuideNeed['state'] = 'need') => ok === undefined ? 'wait' as const : is(ok, otherwise);
  const list: GuideNeed[] = [];
  if (kind === 'song') {
    list.push({ key: 'song', state: is(!!music?.file) });
    if (music?.file) list.push({ key: 'lyrics', state: times ? 'ok' : known(env.reader, 'hint') });
    list.push({ key: 'singer', state: is(seen || scenesOf(m).some(g => g.inputs)) });
    // Without words there is nothing to write the scenes from but the story.
    list.push({ key: 'story', state: is(story, written || words || env.reader !== false ? 'hint' : 'need') });
  } else if (kind === 'media') list.push({ key: 'media', state: is(!!m.media?.length || scenesOf(m).some(g => g.inputs)) }, { key: 'story', state: is(story || written) });
  else list.push({ key: 'story', state: is(story || written) }, { key: 'media', state: is(!!m.media?.length, 'hint') });
  list.push({ key: 'video', state: known(env.videoModel) }, { key: 'planner', state: known(env.planner, written ? 'hint' : 'need') });
  if (env.ffmpeg === false) list.push({ key: 'ffmpeg', state: 'need' });
  if (env.planner && env.forge) list.push({ key: 'forge', state: 'hint' });
  return list;
}

/** What the planner has under way or finished and not yet used. */
export interface GuidePlan { job?: { failed: number; written: number; waits: boolean }; check?: 'plan' | 'unusable' }
/** Where the movie stands: the step that is open unless the user opened another one. */
export function guideStage(m: MovieManifest, s: { making: boolean; planning: boolean; plan: GuidePlan; film: boolean }): GuideStep {
  if (s.planning || s.plan.job || s.plan.check) return 'plan';
  if (s.making) return 'scenes';
  if (s.film) return 'film';
  const scenes = scenesOf(m);
  return !scenes.length ? 'idea' : scenes.some(g => g.state !== 'planned') ? 'scenes' : 'plan';
}

export const planReady = (m: MovieManifest): boolean => { const s = scenesOf(m); return !!s.length && s.every(g => g.state === 'done' || (!!g.text.trim() && boundReady(m, g))); };
/** A finished plan may be used without asking only when there is nothing of the user's it could replace. */
export const mayApply = (m: MovieManifest): boolean => scenesOf(m).every(g => !g.text.trim() && g.state !== 'done');

export type GuideAction = 'describe' | 'song' | 'plan' | 'write' | 'apply' | 'retry' | 'film';
/** How often one run may try each action; a second try of the same one means that it did not help. */
const TRIES: Record<GuideAction, number> = { describe: 1, song: 1, plan: 1, write: 2, apply: 1, retry: 1, film: 1 };
export interface GuideRun { goal: 'plan' | 'film'; done: Partial<Record<GuideAction, number>> }
export interface GuideState { kind: MovieKind; plan: GuidePlan; step: MovieStep; /** Pictures without a note that the planner's model could describe. */ describe: boolean }
/**
 * The next thing the one-button run does: `ready` = its goal is reached, `ask` = the user has to look at the plan (it would replace scenes
 * of theirs, or an outline change waits), `stuck` = the last action did not bring it further.
 */
export function nextGuideAction(m: MovieManifest, run: GuideRun, s: GuideState): GuideAction | 'ready' | 'ask' | 'stuck' {
  const once = (a: GuideAction) => (run.done[a] ?? 0) < TRIES[a] ? a : 'stuck';
  if (s.plan.check === 'unusable' && run.done.plan) return 'stuck';
  if (s.plan.check === 'plan') return mayApply(m) ? once('apply') : 'ask';
  if (s.plan.job) return s.plan.job.waits ? 'ask' : once('write');
  if (planReady(m)) {
    if (run.goal === 'plan') return 'ready';
    return s.step.kind === 'blocked' && s.step.why === 'failed' && s.step.id && !run.done.film ? once('retry') : once('film');
  }
  if (run.done.apply && scenesOf(m).some(scene => !boundReady(m, scene))) return 'stuck';
  if (s.kind === 'song' && !songMode(m)) return once('song');
  if (s.describe && !run.done.describe) return 'describe';
  return once('plan');
}
