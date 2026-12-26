/** Overdrive (UX-34): what `options.speed` comes to for a run. Mirrors `overdrive.rs`, which decides. */
import type { Size } from './resolution.ts';

export type Speed = 'fast' | 'overdrive';
export const speeds: readonly Speed[] = ['fast', 'overdrive'];
export const isSpeed = (v: unknown): v is Speed => v === 'fast' || v === 'overdrive';
export const speedNodes = { sparse: 'BlockSparseAttention', grow: 'DEAS_OverdriveGrow' } as const;
/** Families with measured settings. */
export const speedFamilies: readonly string[] = ['minimax-h3', 'ltx-2', 'ltx-2.5', 'wan'];
/** The choice in force: the person's own, else Fast (owner, 2026-12-26). `''` = Normal. */
export const speedOf = (own: Speed | '' | undefined, family: string | undefined): Speed | '' => own ?? (speedFamilies.includes(family ?? '') ? 'fast' : '');
/** Video tokens of a run. */
export const speedTokens = (family: string | undefined, width: number, height: number, frames: number): number => {
  const [cell, latents] = family === 'minimax-h3' ? [32, Math.floor(frames / 17) * 5 + 2] : family === 'wan' ? [16, Math.floor((frames - 1) / 4) + 1] : [32, Math.floor((frames - 1) / 8) + 1];
  return Math.floor(width / cell) * Math.floor(height / cell) * latents;
};

const TURBO_STEPS = 10, COARSE_SIGMA = 0.94, COARSE_TOKENS = 24_000, SPARSE_TOKENS = 12_288, CACHE_STEPS = 20, GRID = 32, SCALE = 2 / 3;
export interface SpeedRun {
  family?: string; speed?: Speed; steps: number; sampler: string; scheduler: string; shiftVideo: number; width: number; height: number; frames: number;
  compile?: boolean; cache?: boolean; multiPass?: boolean; continuity?: boolean; transition?: boolean; dials?: boolean;
}
export type SpeedReason = 'family' | 'compile' | 'transition' | 'continuity' | 'multiPass' | 'cache' | 'steps' | 'schedule' | 'size' | 'small' | 'tiny' | 'fastOnly';
export interface SpeedPlan { sparse: boolean; coarse?: Size & { steps: number }; /** Skips steps that change little. */ cache?: true; leftOut?: SpeedReason }

export function smallCanvas(width: number, height: number): Size | undefined {
  let best: (Size & { cost: number }) | undefined;
  for (let h = GRID; h < height; h += GRID) for (let w = GRID; w < width; w += GRID) {
    const scale = Math.sqrt(w * h / (width * height)), error = Math.abs(w / h / (width / height) - 1);
    if (scale < 0.6 || scale > 0.75 || error > 0.01) continue;
    const cost = 10 * error + Math.abs(scale - SCALE);
    if (!best || cost < best.cost) best = { width: w, height: h, cost };
  }
  return best && { width: best.width, height: best.height };
}
/** First steps of the `simple` schedule that stay noisy enough to be sampled small. */
export function coarseSteps(steps: number, shift: number): number {
  let count = 0;
  for (let k = 1; k < steps; k++) {
    const t = (1000 - Math.floor(k * 1000 / steps)) / 1000;
    if (shift * t / (1 + (shift - 1) * t) < COARSE_SIGMA) break;
    count++;
  }
  return count;
}
export function speedPlan(r: SpeedRun): SpeedPlan {
  if (!r.speed) return { sparse: false };
  const none = !speedFamilies.includes(r.family ?? '') ? 'family' : r.compile ? 'compile' : r.transition ? 'transition' : undefined;
  if (none) return { sparse: false, leftOut: none };
  const tokens = speedTokens(r.family, r.width, r.height, r.frames);
  if (tokens < SPARSE_TOKENS) return { sparse: false, leftOut: 'tiny' };
  // Not measured with Continuity and Multi-pass, nor with Dials, which change single steps on purpose.
  const long = r.family === 'minimax-h3' && r.steps >= CACHE_STEPS && !r.continuity && !r.multiPass && !r.cache && !r.dials, sparse = { sparse: true, ...(long ? { cache: true as const } : {}) };
  if (r.speed === 'fast') return sparse;
  const alone = r.family !== 'minimax-h3' ? 'fastOnly' : r.continuity ? 'continuity' : r.multiPass ? 'multiPass' : r.cache ? 'cache' : r.steps > TURBO_STEPS ? 'steps' : r.sampler !== 'euler' || r.scheduler !== 'simple' ? 'schedule' : undefined;
  if (alone) return { ...sparse, leftOut: alone };
  const steps = coarseSteps(r.steps, r.shiftVideo), size = smallCanvas(r.width, r.height);
  return !steps ? { sparse: true, leftOut: 'schedule' } : tokens < COARSE_TOKENS ? { sparse: true, leftOut: 'small' } : !size ? { sparse: true, leftOut: 'size' } : { sparse: true, coarse: { ...size, steps } };
}
/** One line that says what a choice does for this run. */
export function speedText(plan: SpeedPlan, t: (key: string, values?: Record<string, string>) => string): string {
  if (plan.coarse) return t('studio.speed.overdriveHint', { count: String(plan.coarse.steps), size: `${plan.coarse.width} × ${plan.coarse.height}` });
  const fast = t(plan.cache ? 'studio.speed.cacheHint' : 'studio.speed.fastHint');
  if (plan.leftOut) return t(plan.sparse ? 'studio.speed.onlyFast' : 'studio.speed.none', { reason: t(`studio.speed.reason.${plan.leftOut}`) }) + (plan.cache ? ` ${fast}` : '');
  return plan.sparse ? fast : '';
}

type Graph = Record<string, unknown>;
type Node = { class_type?: unknown; inputs?: Record<string, unknown> };
/** A saved graph as it was before its first steps were made small, so that readers find one sampler with its own noise,
 * schedule and canvas. The sparse attention node keeps the word. */
export function withoutOverdrive(graph: Graph): Graph {
  const of = (link: unknown): [string, Node] | undefined => Array.isArray(link) && typeof link[0] === 'string' && Object.hasOwn(graph, link[0]) ? [link[0], graph[link[0]] as Node] : undefined;
  const grow = Object.entries(graph).find(([, n]) => (n as Node)?.class_type === speedNodes.grow);
  if (!grow) return graph;
  const g = (grow[1] as Node).inputs ?? {}, small = of(g.sample)?.[1].inputs, schedule = of(g.sigmas)?.[1].inputs?.sigmas;
  if (!small || !schedule) return graph;
  const out: Graph = {};
  for (const [id, n] of Object.entries(graph)) {
    const node = n as Node, inputs = node?.inputs;
    if (/^OD(C|5$|B$|S$|G$|N$)/.test(id)) continue;
    if (node?.class_type === speedNodes.sparse) out[id] = { ...node, inputs: { ...inputs, deas_speed: 'overdrive' } };
    else if (of(inputs?.latent_image)?.[0] === grow[0]) out[id] = { ...node, inputs: { ...inputs, noise: small.noise, sigmas: schedule, latent_image: g.target } };
    else out[id] = n;
  }
  return out;
}
