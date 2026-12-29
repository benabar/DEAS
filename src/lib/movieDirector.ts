import { applyRefPrefill } from './h3Prompt.ts';
import { MOVIE_LIMITS, mediaRoleText, sceneLoras, type MovieItem, type MovieManifest } from './movieManifest.ts';
import { scriptShotsOf } from './movieScript.ts';
import type { WizardHandoff } from './wizards.ts';

export interface MovieIdentity { id: string; name: string; refmods?: string[] }
export interface DirectorBinding {
  type: 'image' | 'video' | 'audio';
  path: string;
  slot: number;
  mediaMode?: 'video';
  trimStart?: number;
  trimEnd?: number;
}
export interface MovieDirectorTake {
  prompt: string;
  media: DirectorBinding[];
  refmodKinds: string[][];
  refmods: { slot: number; name: string; strength: number; description?: string }[];
}

export const directorLanguage = (text: string) => /^[A-Za-z][A-Za-z -]{0,39}$/.test(text);
export const directorText = (text: string) => !/[<>\[\]\x00-\x08\x0b-\x1f]|\b(?:Picture|Audio|Video|Subject|RefMod|Shot)\s*\d+\b|\bS\d+\b|\b(?:subject_definitions|summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music)\s*:/i.test(text);

export function directorDialogue(label: string, speaker: string, voice: string, language: string, words: string): string {
  return `${label} (${speaker}) says in ${voice}: <d>[${language}] ${words}</d>`;
}

export function directorPrompt(description: string, definitions: string[], summary: string, retention: string[], soundscape: string): string {
  return applyRefPrefill(description, {
    subject_definitions: definitions.join('\n'), summary, retention_analysis: retention.join('\n'), overall_soundscape: soundscape,
  });
}

/** Stable speaker IDs are assigned in first-speaking order, independently of reference order. */
export function directorSpeakers(owners: Iterable<string>): Map<string, string> {
  const result = new Map<string, string>();
  for (const owner of owners) if (!result.has(owner)) result.set(owner, `S${result.size + 1}`);
  return result;
}

/** The bounded REF2VA compiler for a Movie Maker take. The engine receives the
 * chain's shared refs, while each step cites only its own active identities. */
export function movieDirectorTake(
  movie: MovieManifest, scene: MovieItem, takes: readonly MovieItem[],
  refs: WizardHandoff['videoRefs'], mods: WizardHandoff['refmods'], effectiveSeconds: number,
): MovieDirectorTake | undefined {
  if (!scene.scripted) return;
  const require = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
  };
  const modOwners = new Map((movie.cast ?? []).flatMap(person => (person.refmods ?? []).map(name => [name, person.id] as const)));
  const cast = new Map(movie.cast?.map(person => [person.id, person.name]));
  const pool = new Map(movie.media?.map(file => [file.path, file]));
  const owners = new Map(movie.media?.map(file => [file.path, file.characterId]));
  const shots = scriptShotsOf(scene), activeRefs = scene.inputs?.refs ?? [];
  const voiceKey = (id?: string) => id ?? '';
  const shotLines = shots.map(shot => (scene.dialogue ?? []).filter(line => (line.shotId ?? shots[0].id) === shot.id));
  const lines = shotLines.flat();
  require(lines.length === (scene.dialogue?.length ?? 0), 'Every dialogue line needs an existing shot.');
  const implicit = activeRefs.filter(ref => ref.media !== 'audio').flatMap(ref => owners.get(ref.path) ?? []);
  const visible = shots.map((shot, index) => new Set([...(shot.characters ?? (index === 0 ? implicit : [])),
    ...shotLines[index].flatMap(line => !line.voiceover && line.characterId ? [line.characterId] : [])]));
  const active = new Set(visible.flatMap(ids => [...ids]));
  require([...active].every(id => cast.has(id)), 'A scene association refers to an unknown identity.');
  for (const ref of activeRefs) {
    const file = pool.get(ref.path);
    require(owners.get(ref.path) || !((ref.who?.length || ref.boxes?.length || /^(?:character|group)-/.test(ref.label ?? ''))
      || (file && /^ \[characters? \d/.test(mediaRoleText(file)))), 'Associate each character reference with a permanent identity.');
  }
  require((mods ?? []).every(mod => modOwners.has(mod.name)), 'Associate each RefMod with a permanent character identity.');
  const selectedMods = (mods ?? []).filter(mod => active.has(modOwners.get(mod.name)!));
  require(selectedMods.length <= MOVIE_LIMITS.refmods, 'This take has more than eight applicable RefMods.');
  const latentCounts = { image: 0, video: 0 };
  const refmodKinds = selectedMods.map(mod => {
    require(mod.kinds?.length, 'Read the RefMod library to verify the entries in each selected bundle.');
    for (const kind of mod.kinds!) {
      if (kind !== 'image' && kind !== 'video') {
        throw new Error('Character RefMods require native image or video entries. Use separate voice files for dialogue.');
      }
      latentCounts[kind]++;
    }
    return [...mod.kinds!];
  });
  const refmods = selectedMods.map((mod, n) => {
    require(directorText(mod.description), 'Remove technical labels from RefMod descriptions.');
    const description = mod.description.trim();
    return { slot: n + 1, name: mod.name, strength: mod.strength, ...(description ? { description } : {}) };
  });
  const media: DirectorBinding[] = [];
  const labels = new Map<string, string>();
  const numbers = { image: 0, video: 0, audio: 0 };
  const totals = { video: 0, audio: 0 };
  for (const ref of refs ?? []) {
    const { media: type, path, trimStart, trimEnd } = ref;
    require(type !== 'video' || ref.mediaMode === 'video', 'Structured scenes use standalone voice files and video without an attached audio lane.');
    const slot = numbers[type]++;
    const label = `<${{ image: 'Picture', video: 'Video', audio: 'Audio' }[type]} ${slot + 1}>`;
    labels.set(path, label);
    if (type !== 'image') {
      const start = trimStart ?? 0, end = trimEnd ?? ref.sourceDuration;
      require(end !== undefined && end <= (ref.sourceDuration ?? 3600) && end <= 3600 && end - start >= 2 && end - start <= 15,
        'Set a valid 2–15 second trim on each voice or video in the scene inputs.');
      totals[type] += end! - start;
      media.push({ type, path, slot, ...(type === 'video' ? { mediaMode: 'video' } : {}), trimStart: start, trimEnd: end });
    } else media.push({ type, path, slot });
  }
  require(numbers.image <= 9 && numbers.video <= 3 && numbers.audio <= 3 && media.length <= 12, 'This take exceeds the H3 reference count.');
  // DaSiWa labels each pre-encoded member once in its native lane. File trim limits apply only to ordinary media.
  require(numbers.image + latentCounts.image <= 9 && numbers.video + latentCounts.video <= 3 &&
    media.length + latentCounts.image + latentCounts.video <= 12, 'This take exceeds the H3 reference budget including RefMods.');
  require(numbers.image + numbers.video + latentCounts.image + latentCounts.video > 0, 'Add a picture or video reference to this H3 take.');
  require(totals.audio <= 15 && totals.video <= 15, 'Each audio and video lane can carry up to 15 seconds of references.');
  const seconds = scene.seconds ?? 0;
  require(seconds >= 2 && seconds <= 15, 'The structured H3 take must fit the 2–15 second frame budget.');
  require(shots.every((shot, n) => Number.isFinite(shot.at) && Math.abs(shot.at * 1000 - Math.round(shot.at * 1000)) < 1e-8 &&
    (n === 0 ? shot.at === 0 : shot.at > shots[n - 1].at && shot.at < effectiveSeconds)),
    'Shot times must increase from zero and stay within the take, in whole milliseconds.');

  const actors = [...cast.keys()].filter(id => active.has(id));
  const subject = (id: string) => `<Subject ${actors.indexOf(id) + 1}>`;
  const speakers = directorSpeakers(lines.map(line => voiceKey(line.characterId)));
  const triggers = sceneLoras(movie, takes[0]).flatMap(lora => lora.trigger?.trim() ? [lora.trigger.trim()] : []);
  const named = new Set([...actors, ...lines.flatMap(line => line.characterId ?? [])]);
  const prose = [...shots.map(shot => shot.action), ...triggers, scene.entry ?? '', scene.exit ?? '', ...[...named].map(id => cast.get(id) ?? '')];
  require(prose.every(directorText), 'Remove technical labels and prompt section markers from the scene description or identity names.');
  require(shots.every(shot => shot.action.trim()), 'Write an action for every shot.');
  const voices = new Set<string>();
  const definitions = actors.map(id => {
    const pictures = activeRefs.filter(ref => ref.media !== 'audio' && owners.get(ref.path) === id).map(ref => labels.get(ref.path));
    const aliases = refmods.filter(mod => modOwners.get(mod.name) === id).map(mod => `<RefMod ${mod.slot}>`);
    const appearance = [...pictures, ...aliases];
    require(appearance.length, 'Give every on-screen character an associated visual reference or visual RefMod.');
    return `${subject(id)} is ${cast.get(id)}, with the appearance in ${appearance.join(' and ')}.`;
  });
  const retention = actors.map(id => `${subject(id)}: partially_preserved - keep the character identity consistent.`);
  const offscreen = (id?: string) => id ? `Off-screen voice of ${cast.get(id)}` : 'Voice-over';
  for (const ref of activeRefs) {
    const label = labels.get(ref.path), id = owners.get(ref.path);
    require(label, 'A scene reference is missing from this take.');
    if (ref.media === 'audio') {
      require(id && cast.has(id), 'Associate each voice file with a permanent identity.');
      if (!id || !speakers.has(id)) continue;
      require(!voices.has(id), 'Use one voice file per speaking identity.');
      voices.add(id);
      definitions.push(`${label} lends its timbre to ${active.has(id) ? subject(id) : offscreen(id)} (${speakers.get(id)}).`);
      retention.push(`${label}: reference - borrow the voice timbre and follow the scripted words.`);
    } else if (!id) {
      definitions.push(`${label} guides ${ref.media === 'video' ? 'background motion' : 'the setting'}.`);
      retention.push(`${label}: weak_reference - retain the scene guidance.`);
    }
  }
  for (const line of lines) {
    const id = line.characterId;
    require(line.voiceover ? !id || cast.has(id) : id && cast.has(id), 'Assign every on-screen line to a permanent identity, or explicitly mark it as voice-over.');
    require(line.voiceover || (id && voices.has(id)), 'Every on-screen speaker needs one associated voice reference in this scene.');
  }
  const timestamp = (at: number) => `00:${at.toFixed(3).padStart(6, '0')}`;
  const description = shots.map((shot, n) => {
    const speech = shotLines[n].map(line => {
      const language = line.language ?? 'English';
      require(line.line.trim() && directorText(line.line) && directorText(line.delivery ?? '') && directorLanguage(language),
        'Use nonempty plain dialogue and plain delivery and language text.');
      return directorDialogue(line.voiceover ? offscreen(line.characterId) : subject(line.characterId!),
        speakers.get(voiceKey(line.characterId))!, line.delivery?.trim() || 'their own voice', language, line.line);
    });
    const onScreen = shot.characters?.length ? `On screen: ${[...visible[n]].map(subject).join(', ')}.` : '';
    return `[Shot ${n + 1}] ${[n ? `At ${timestamp(shot.at)}, the camera cuts.` : scene.entry?.trim(), onScreen,
      shot.action.trim(), ...(n === 0 ? triggers : []), ...speech, n === shots.length - 1 ? scene.exit?.trim() : ''].filter(Boolean).join(' ')}`;
  }).join('\n');
  const prompt = directorPrompt(description, definitions,
    `[reference generation${voices.size ? ' + audio reference' : ''}] ${shots[0].action.trim()}`, retention, 'Natural ambience and action sounds.');
  require(Array.from(prompt).length <= 7000, 'The compiled H3 prompt exceeds 7,000 characters.');
  return { prompt, media, refmods, refmodKinds };
}
