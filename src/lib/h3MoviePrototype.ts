import { applyRefPrefill } from './h3Prompt.ts';
import { videoFrames } from './videoIntent.ts';
import families from '../families/builtin.json' with { type: 'json' };

const family = families.find(item => item.id === 'minimax-h3')!.video!;
const { min: minSeconds, max: maxSeconds } = family.segment!;
const maxPromptChars = family.prompt!.maxChars;

type Kind = 'image' | 'audio' | 'video' | 'refmod';
type Entity = { id: string; name: string };
type Character = Entity & { appearance: string; personality: string; voice: string };
type Asset = { id: string; owner: string; kind: Kind; file: string; seconds?: number; fps?: number; strength?: number };
type Selection = { asset: string; trimStart?: number; trimEnd?: number };
type Actor = { character: string; outfit: string; expression: string; placement: string; refs: Selection[] };
type Line = { id: string; speaker: string; language: string; words: string };
type Shot = { id: string; at: number; camera: string; action: string; visible: string[]; lines: Line[] };
type Scene = { id: string; title: string; place: string; placeRefs: Selection[]; cast: Actor[]; frames: number;
  look: string; action: string; soundscape: string; shots: Shot[]; locks: string[] };
export type Project = { version: 1; id: string; characters: Character[]; places: Entity[]; assets: Asset[]; scenes: Scene[] };
type Binding = { label: string; owner: string; asset: string; file: string; trimStart?: number; trimEnd?: number };
type Clip = { file: string; trimStart: number; trimEnd: number };
type RefMod = { slot: number; name: string; strength: number; description: string };
type QueueFields = { family: 'minimax-h3'; mode: 'ref2va'; frameRate: 24; frames: number; positivePrompt: string;
  images: string[]; videos: Clip[]; audio: Clip[]; refmods?: RefMod[] };
type Compiled = { scene: string; references: Binding[]; queue: QueueFields };

function requireValue(ok: unknown, where: string, reason: string): asserts ok {
  if (!ok) throw new Error(`${where} — ${reason}`);
}
function row(value: unknown, allowed: string, at: string): Record<string, unknown> {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value), at, 'expected an object');
  const data = value as Record<string, unknown>;
  for (const key of Object.keys(data)) requireValue(allowed.split(' ').includes(key), `${at}.${key}`, 'unknown field');
  return data;
}
function list(value: unknown, max: number, at: string): unknown[] {
  requireValue(Array.isArray(value) && value.length <= max, at, `expected a list of up to ${max} entries`);
  return value;
}
function id(value: unknown, at: string): asserts value is string {
  requireValue(typeof value === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(value), at, 'invalid permanent ID');
}
function number(value: unknown, min: number, max: number, at: string): asserts value is number {
  requireValue(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max, at, `expected ${min} through ${max}`);
}
function prose(value: unknown, at: string, max = 600): asserts value is string {
  requireValue(typeof value === 'string' && value.trim().length > 0 && value.length <= max, at, 'invalid text length');
  requireValue(!/[<>\[\]\r\n\u0000-\u001f]|\b(?:Picture|Audio|Video|Subject|RefMod|Shot)\s*\d+\b|\bS\d+\b|\b(?:subject_definitions|summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music)\s*:/i.test(value),
    at, 'technical markers are assigned by the compiler');
}
function unique(values: string[], at: string) {
  requireValue(new Set(values).size === values.length, at, 'duplicate entries');
}
function entity(value: unknown, keys: string, at: string) {
  const item = row(value, keys, at);
  id(item.id, `${at}.id`);
  prose(item.name, `${at}.name`, 80);
  return item;
}
function selections(value: unknown, at: string) {
  for (const entry of list(value, 20, at)) {
    const item = row(entry, 'asset trimStart trimEnd', at);
    id(item.asset, `${at}.asset`);
    if (item.trimStart !== undefined) number(item.trimStart, 0, 3600, `${at}.trimStart`);
    if (item.trimEnd !== undefined) number(item.trimEnd, 0, 3600, `${at}.trimEnd`);
  }
}
function lines(value: unknown, at: string) {
  for (const entry of list(value, 32, at)) {
    const line = row(entry, 'id speaker language words', at);
    id(line.id, `${at}.id`);
    id(line.speaker, `${at}.speaker`);
    requireValue(typeof line.language === 'string' && /^[A-Z][a-z]+(?: [A-Z][a-z]+)?$/.test(line.language), at, 'use an English language name');
    prose(line.words, `${at}.words`, 500);
  }
}

// One lock per independently editable field. Shot and character IDs keep locks stable across reorder.
function fields(scene: Scene) {
  const targets = new Map<string, { get: () => unknown; set: (value: never) => void; proposed: boolean }>();
  const add = <T extends object, K extends keyof T>(item: T, key: K, path: string, proposed: boolean) =>
    targets.set(path, { get: () => item[key], set: (value: T[K]) => { item[key] = value; }, proposed });
  for (const key of ['look', 'action', 'soundscape'] as const) add(scene, key, key, true);
  for (const key of ['title', 'place', 'placeRefs', 'cast', 'frames'] as const) add(scene, key, key, false);
  add(scene, 'shots', 'shots', true);
  for (const actor of scene.cast) {
    for (const key of ['outfit', 'expression', 'placement', 'refs'] as const) add(actor, key, `cast.${actor.character}.${key}`, key !== 'refs');
  }
  for (const shot of scene.shots) {
    for (const key of ['at', 'camera', 'action', 'visible', 'lines'] as const) add(shot, key, `shots.${shot.id}.${key}`, true);
    for (const line of shot.lines) {
      for (const key of ['speaker', 'language', 'words'] as const) add(line, key, `shots.${shot.id}.lines.${line.id}.${key}`, true);
    }
  }
  return targets;
}

function read(value: unknown): Project {
  const project = row(value, 'version id characters places assets scenes', 'project');
  requireValue(project.version === 1, 'project.version', 'unsupported project version');
  id(project.id, 'project.id');
  for (const entry of list(project.characters, 60, 'characters')) {
    const person = entity(entry, 'id name appearance personality voice', 'character');
    for (const key of ['appearance', 'personality', 'voice']) prose(person[key], `character ${person.id}.${key}`);
  }
  for (const entry of list(project.places, 60, 'places')) entity(entry, 'id name', 'place');
  for (const entry of list(project.assets, 240, 'assets')) {
    const asset = row(entry, 'id owner kind file seconds fps strength', 'asset');
    id(asset.id, 'asset.id');
    id(asset.owner, `asset ${asset.id}.owner`);
    requireValue(['image', 'audio', 'video', 'refmod'].some(kind => kind === asset.kind), `asset ${asset.id}`, 'unknown media kind');
    const file = asset.kind === 'refmod' ? /^[a-zA-Z0-9_-]+$/ : /^deas-inputs\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/;
    requireValue(typeof asset.file === 'string' && file.test(asset.file), `asset ${asset.id}`, 'expected a fixture placement or bare RefMod name');
    if (asset.kind === 'audio' || asset.kind === 'video') number(asset.seconds, 2, 3600, `asset ${asset.id}.seconds`);
    if (asset.kind === 'video') number(asset.fps, 24, 24, `asset ${asset.id}.fps`);
    if (asset.kind === 'refmod') number(asset.strength, 0.000001, 1, `asset ${asset.id}.strength`);
  }
  for (const entry of list(project.scenes, 60, 'scenes')) {
    const scene = row(entry, 'id title place placeRefs cast frames look action soundscape shots locks', 'scene');
    id(scene.id, 'scene.id');
    const at = `scene ${scene.id}`;
    id(scene.place, `${at}.place`);
    for (const key of ['title', 'look', 'action', 'soundscape']) prose(scene[key], `${at}.${key}`);
    number(scene.frames, minSeconds * family.fps, maxSeconds * family.fps, `${at}.frames`);
    selections(scene.placeRefs, `${at}.placeRefs`);
    for (const entry of list(scene.cast, 16, `${at}.cast`)) {
      const actor = row(entry, 'character outfit expression placement refs', `${at}.cast`);
      id(actor.character, `${at}.cast.character`);
      for (const key of ['outfit', 'expression', 'placement']) prose(actor[key], `${at}.${actor.character}.${key}`);
      selections(actor.refs, `${at}.${actor.character}.refs`);
    }
    for (const entry of list(scene.shots, 12, `${at}.shots`)) {
      const shot = row(entry, 'id at camera action visible lines', `${at}.shot`);
      id(shot.id, `${at}.shot.id`);
      for (const key of ['camera', 'action']) prose(shot[key], `${at}.${shot.id}.${key}`);
      number(shot.at, 0, 15, `${at}.${shot.id}.at`);
      for (const person of list(shot.visible, 16, `${at}.${shot.id}.visible`)) id(person, `${at}.${shot.id}.visible`);
      lines(shot.lines, `${at}.${shot.id}.lines`);
    }
    for (const lock of list(scene.locks, 400, `${at}.locks`)) {
      requireValue(typeof lock === 'string' && fields(scene as unknown as Scene).has(lock), at, `unknown lock ${String(lock)}`);
    }
  }
  const result = project as unknown as Project;
  const owners = [...result.characters, ...result.places].map(item => item.id);
  unique(owners, 'character and place IDs');
  unique(result.assets.map(item => item.id), 'asset IDs');
  unique(result.assets.map(item => item.file.toLowerCase()), 'asset placements');
  unique(result.scenes.map(item => item.id), 'scene IDs');
  for (const asset of result.assets) requireValue(owners.includes(asset.owner), `asset ${asset.id}`, 'unknown owner');
  return result;
}

const tag = (kind: string, n: number) => `<${kind} ${n}>`;
const timestamp = (at: number) => {
  const ms = Math.round(at * 1000);
  return `00:${String(Math.floor(ms / 1000)).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};

function compile(project: Project, scene: Scene): Compiled {
  const at = `scene ${scene.id}`;
  requireValue(videoFrames('minimax-h3', scene.frames / family.fps, family.fps) === scene.frames, at, 'duration must use the H3 frame grid (17k + 5 at 24 fps)');
  const place = project.places.find(item => item.id === scene.place);
  requireValue(place, at, `unknown place ${scene.place}`);
  const castIds = scene.cast.map(actor => actor.character);
  unique(castIds, `${at}.cast`);
  const people = scene.cast.map(({ character }) => {
    const person = project.characters.find(item => item.id === character);
    requireValue(person, at, `unknown character ${character}`);
    return person;
  });
  const authored = [scene.look, scene.action, scene.soundscape, ...scene.shots.flatMap(shot => [shot.camera, shot.action]),
    ...scene.cast.flatMap(actor => [actor.outfit, actor.expression, actor.placement])];
  for (const person of project.characters) {
    if (castIds.includes(person.id)) continue;
    const name = person.name.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exactName = new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, 'iu');
    requireValue(!authored.some(value => exactName.test(value.normalize('NFC'))), at,
      `narrative prose names absent character ${person.id}`);
  }
  const subject = (owner: string) => tag('Subject', [...castIds, place.id].indexOf(owner) + 1);
  const speakers = new Map<string, string>();
  let last = -1;
  unique(scene.shots.map(shot => shot.id), `${at}.shots`);
  requireValue(scene.shots.length, at, 'at least one shot is required');
  const allLines: Line[] = [];
  for (const [i, shot] of scene.shots.entries()) {
    const where = `${at} / shot ${shot.id}`;
    requireValue(Math.abs(Math.round(shot.at * 1000) - shot.at * 1000) < 1e-8 &&
      (i === 0 ? shot.at === 0 : shot.at > last && shot.at < scene.frames / 24), where, 'cut times must increase from zero and stay within the take, at millisecond precision');
    last = shot.at;
    unique(shot.visible, `${where}.visible`);
    for (const owner of shot.visible) requireValue(castIds.includes(owner), where, `character ${owner} is absent from the scene`);
    for (const line of shot.lines) {
      requireValue(shot.visible.includes(line.speaker), `${where} / line ${line.id}`, `speaker ${line.speaker} is absent from this shot`);
      if (!speakers.has(line.speaker)) speakers.set(line.speaker, `S${speakers.size + 1}`);
      allLines.push(line);
    }
  }
  requireValue(allLines.length <= 32, at, 'maximum 32 dialogue lines per take');
  unique(allLines.map(line => line.id), `${at}.dialogue IDs`);
  unique(allLines.map(line => JSON.stringify([line.speaker, line.words.normalize('NFC').trim().replace(/\s+/g, ' ')])), `${at}.dialogue text`);
  for (const owner of castIds) requireValue(scene.shots.some(shot => shot.visible.includes(owner)), at, `cast member ${owner} never appears`);

  const queue: QueueFields = { family: 'minimax-h3', mode: 'ref2va', frameRate: 24, frames: scene.frames,
    positivePrompt: '', images: [], audio: [], videos: [] };
  const refmods: RefMod[] = [];
  const references: Binding[] = [];
  const selected = new Set<string>();
  const voiced = new Set<string>();
  for (const { owner, refs } of [...scene.cast.map(actor => ({ owner: actor.character, refs: actor.refs })), { owner: place.id, refs: scene.placeRefs }]) {
    for (const ref of refs) {
      const where = `${at} / ${owner} / ${ref.asset}`;
      const asset = project.assets.find(item => item.id === ref.asset);
      requireValue(asset, where, 'reference does not exist in the catalog');
      requireValue(asset.owner === owner, where, `reference belongs to ${asset.owner}`);
      requireValue(!selected.has(asset.id), where, 'reference selected twice');
      selected.add(asset.id);
      const { id, file, kind } = asset;
      const bind = (label: string, trim?: Clip) => references.push({ label, owner, asset: id, file, ...trim });
      requireValue((kind === 'audio' || kind === 'video') || (ref.trimStart === undefined && ref.trimEnd === undefined), where, 'trim is only valid for a clip');
      if (kind === 'image') {
        bind(tag('Picture', queue.images.push(file)));
      } else if (kind === 'refmod') {
        const slot = refmods.length + 1;
        refmods.push({ slot, name: file, strength: asset.strength!, description: `${owner} visual identity` });
        bind(tag('RefMod', slot));
      } else {
        const trimStart = ref.trimStart ?? 0;
        const trimEnd = ref.trimEnd ?? asset.seconds!;
        requireValue(trimEnd <= asset.seconds! && trimEnd <= 3600 && trimEnd - trimStart >= 2 && trimEnd - trimStart <= 15, where,
          'trim must be within the source and leave 2–15 seconds');
        const clip = { file, trimStart, trimEnd };
        if (kind === 'audio') {
          requireValue(speakers.has(owner) && !voiced.has(owner), where, 'one voice reference per speaking character');
          voiced.add(owner);
          bind(tag('Audio', queue.audio.push(clip)), clip);
        } else {
          requireValue(owner === place.id, where, 'this prototype accepts silent motion clips on places only');
          bind(tag('Video', queue.videos.push(clip)), clip);
        }
      }
    }
  }
  const count = queue.images.length + queue.videos.length + queue.audio.length;
  requireValue(queue.images.length <= 9 && queue.videos.length <= 3 && queue.audio.length <= 3 && count <= family.maxReferences, at,
    'REF2VA allows up to 9 pictures, 3 videos, 3 audio clips and 12 timeline references in total');
  requireValue(refmods.length <= 8, at, 'REF2VA allows up to 8 RefMods');
  // This prototype uses image-only bundles with one latent picture each.
  requireValue(queue.images.length + refmods.length <= 9 && count + refmods.length <= family.maxReferences, at, 'reference budget exceeded after expanding image RefMods');
  for (const [kind, clips] of [['audio', queue.audio], ['video', queue.videos]] as const) {
    requireValue(clips.reduce((total, clip) => total + clip.trimEnd - clip.trimStart, 0) <= 15, at, `total ${kind} reference duration exceeds 15 seconds`);
  }
  requireValue(queue.images.length + queue.videos.length + refmods.length > 0, at, 'REF2VA requires a visual reference');

  const definitions = people.map(person => {
    const visual = references.filter(ref => ref.owner === person.id && !ref.label.startsWith('<Audio ')).map(ref => ref.label);
    return `${subject(person.id)} is ${person.name}, ${person.appearance}${visual.length ? `. Visual identity from ${visual.join(' and ')}` : ''}.`;
  });
  const placePictures = references.filter(ref => ref.owner === place.id && !ref.label.startsWith('<Video ')).map(ref => ref.label);
  definitions.push(`${subject(place.id)} is ${place.name}${placePictures.length ? `. Appearance from ${placePictures.join(' and ')}` : ''}.`);
  const retention = [...castIds, place.id].map(owner => {
    const visual = references.filter(ref => ref.owner === owner && /^<(Picture|RefMod) /.test(ref.label)).map(ref => ref.label);
    return `${subject(owner)}: ${visual.length ? `partially_preserved - retain the identity or setting from ${visual.join(' and ')}.` : 'weak_reference - stage the described subject in the target.'}`;
  });
  for (const ref of references) {
    if (ref.label.startsWith('<Audio ')) {
      definitions.push(`${ref.label} lends its timbre to ${subject(ref.owner)} (${speakers.get(ref.owner)}).`);
      retention.push(`${ref.label}: reference - borrow the voice timbre and follow the scripted words.`);
    } else if (ref.label.startsWith('<Video ')) {
      definitions.push(`${ref.label} shows motion in ${subject(place.id)}.`);
      retention.push(`${ref.label}: weak_reference - borrow the background movement.`);
    }
  }
  const shots = scene.shots.map((shot, i) => {
    const acting = shot.visible.map(owner => {
      const actor = scene.cast.find(item => item.character === owner)!;
      return `${subject(owner)} wears ${actor.outfit}, looks ${actor.expression}, and stands ${actor.placement}.`;
    });
    const speech = shot.lines.map(line => {
      const person = people.find(item => item.id === line.speaker)!;
      return `${subject(line.speaker)} (${speakers.get(line.speaker)}) says in ${person.voice}: <d>[${line.language}] ${line.words}</d>`;
    });
    return `[Shot ${i + 1}] ${i ? `At ${timestamp(shot.at)}, the camera cuts. ` : ''}${shot.camera}. ${shot.action}. ${[...acting, ...speech].join(' ')}`.trim();
  });
  queue.positivePrompt = applyRefPrefill(`${scene.look}. ${scene.action} at ${subject(place.id)}.\n\n${shots.join('\n\n')}`, {
    subject_definitions: definitions.join('\n'),
    summary: `[reference generation${queue.audio.length ? ' + audio reference' : ''}] ${scene.action} at ${subject(place.id)}.`,
    retention_analysis: retention.join('\n'),
    overall_soundscape: scene.soundscape,
  });
  requireValue(Array.from(queue.positivePrompt).length <= maxPromptChars, at, `compiled prompt exceeds ${maxPromptChars} characters`);
  if (refmods.length) queue.refmods = refmods;
  const lanes = ['<Picture ', '<Video ', '<Audio ', '<RefMod '];
  const lane = (ref: Binding) => lanes.findIndex(prefix => ref.label.startsWith(prefix));
  references.sort((a, b) => lane(a) - lane(b));
  return { scene: scene.id, references, queue };
}

function sceneOf(project: Project, sceneId: string): Scene {
  const scene = project.scenes.find(item => item.id === sceneId);
  requireValue(scene, sceneId, 'unknown scene');
  return scene;
}

export function compileScene(project: Project, sceneId: string) {
  return compile(read(project), sceneOf(project, sceneId));
}

export function reopenProject(json: string): Project {
  requireValue(json.length <= 512_000, 'project', 'file exceeds the prototype size limit');
  const project = read(JSON.parse(json));
  for (const scene of project.scenes) compile(project, scene);
  return project;
}

export function setLock(project: Project, sceneId: string, field: string, locked: boolean): Project {
  const next = structuredClone(project);
  const scene = sceneOf(next, sceneId);
  requireValue(fields(scene).has(field), field, 'unknown lock target');
  scene.locks = locked ? [...new Set([...scene.locks, field])] : scene.locks.filter(item => item !== field);
  return next;
}

/** All edits are atomic, bound to one scene, and checked against both direct and nested locks. */
export function applySceneEdit(project: Project, sceneId: string, input: unknown, source: 'user' | 'planner'): Project {
  const edit = row(input, 'scene field value', 'edit');
  requireValue(edit.scene === sceneId, 'edit.scene', 'proposal targets a different scene');
  requireValue(typeof edit.field === 'string', 'edit.field', 'expected a field path');
  const next = structuredClone(project);
  const scene = sceneOf(next, sceneId);
  const current = fields(scene);
  const target = current.get(edit.field);
  requireValue(target && (source === 'user' || target.proposed), edit.field, 'field is outside the planner contract or does not exist');
  for (const locked of scene.locks) requireValue(edit.field !== locked && !edit.field.startsWith(`${locked}.`), locked, 'field is locked');
  // Values are accepted only after the closed project schema has validated the entire candidate.
  target.set(structuredClone(edit.value) as never);
  read(next);
  const updated = fields(scene);
  for (const locked of scene.locks) {
    requireValue(updated.has(locked) && JSON.stringify(updated.get(locked)!.get()) === JSON.stringify(current.get(locked)!.get()),
      locked, 'edit would change a locked field');
  }
  compile(next, scene);
  return next;
}

/** Approve the exact graph inputs represented by this preview; the mock emits these same serialized fields. */
export const approveScene = (project: Project, sceneId: string) => JSON.stringify(compileScene(project, sceneId));

export function captureMockQueue(project: Project, sceneId: string, approved: string): string {
  requireValue(approveScene(project, sceneId) === approved, sceneId, 'approval is stale or does not match this scene');
  return JSON.stringify((JSON.parse(approved) as Compiled).queue);
}
