import { applyRefPrefill } from './h3Prompt.ts';
import { sceneLoras, type MovieItem, type MovieManifest } from './movieManifest.ts';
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
  refs: WizardHandoff['videoRefs'], mods: WizardHandoff['refmods'],
): MovieDirectorTake | undefined {
  if (!scene.scripted) return;
  const require = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
  };
  const modOwners = new Map((movie.cast ?? []).flatMap(person => (person.refmods ?? []).map(name => [name, person.id] as const)));
  const refmods = (mods ?? []).map((mod, n) => {
    require(modOwners.has(mod.name) && mod.kinds?.length === 1 && mod.kinds[0] === 'image',
      'Associate every RefMod with an identity and read its media kind. Structured scenes accept image RefMods.');
    const description = mod.description.trim();
    return { slot: n + 1, name: mod.name, strength: mod.strength, ...(description ? { description } : {}) };
  });
  const cast = new Map(movie.cast?.map(person => [person.id, person.name]));
  const owners = new Map(movie.media?.map(file => [file.path, file.characterId]));
  const media: DirectorBinding[] = [];
  const labels = new Map<string, string>();
  const numbers = { image: 0, video: 0, audio: 0 };
  const totals = { video: 0, audio: 0 };
  for (const ref of refs ?? []) {
    const { media: type, path, trimStart, trimEnd } = ref;
    require(type !== 'video' || ref.mediaMode === 'video', 'Structured scenes use standalone voice files and video without an attached audio lane.');
    for (const related of takes.flatMap(shot => shot.inputs?.refs ?? []).filter(r => r.path === path)) {
      require(related.trimStart === trimStart && related.trimEnd === trimEnd, 'Each file needs the same trim throughout a seamless chain.');
    }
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
  require(numbers.image + refmods.length <= 9 && media.length + refmods.length <= 12, 'This take exceeds the H3 reference budget including RefMods.');
  require(numbers.image + numbers.video + refmods.length > 0, 'Add a picture or video reference to this H3 take.');
  require(totals.audio <= 15 && totals.video <= 15, 'Each audio and video lane can carry up to 15 seconds of references.');
  const seconds = scene.seconds ?? 0;
  require(seconds >= 2 && seconds <= 15, 'The structured H3 take must fit the 2–15 second frame budget.');

  const lines = scene.dialogue ?? [];
  const activeRefs = scene.inputs?.refs ?? [];
  const ownMods = new Set(scene.inputs?.refmods?.map(mod => mod.name));
  const projectMods = new Set(movie.refmods?.map(mod => mod.name));
  const active = new Set([...activeRefs.filter(ref => ref.media !== 'audio').map(ref => owners.get(ref.path)),
    ...[...ownMods].map(name => modOwners.get(name)), ...lines.map(line => line.characterId)]
    .filter((id): id is string => !!id));
  require([...active].every(id => cast.has(id)), 'A scene association refers to an unknown identity.');
  const actors = [...cast.keys()].filter(id => active.has(id));
  const subject = (id: string) => `<Subject ${actors.indexOf(id) + 1}>`;
  const speakers = directorSpeakers(lines.map(line => line.characterId ?? ''));
  const triggers = sceneLoras(movie, takes[0]).flatMap(lora => lora.trigger?.trim() ? [lora.trigger.trim()] : []);
  const prose = [scene.draft ?? scene.text, ...triggers, scene.entry ?? '', scene.exit ?? '', ...actors.map(id => cast.get(id) ?? '')];
  require(prose.every(directorText), 'Remove technical labels and prompt section markers from the scene description or identity names.');
  const said = new Set<string>();
  const voices = new Set<string>();
  const definitions = actors.map(id => {
    const name = cast.get(id);
    const pictures = activeRefs.filter(ref => ref.media === 'image' && owners.get(ref.path) === id).map(ref => labels.get(ref.path));
    const aliases = refmods.filter(mod => modOwners.get(mod.name) === id && (ownMods.has(mod.name) || projectMods.has(mod.name)))
      .map(mod => `<RefMod ${mod.slot}>`);
    const appearance = [...pictures, ...aliases];
    return `${subject(id)} is ${name}${appearance.length ? `, with the appearance in ${appearance.join(' and ')}` : ''}.`;
  });
  const retention = actors.map(id => `${subject(id)}: partially_preserved - keep the character identity consistent.`);
  for (const ref of activeRefs) {
    const label = labels.get(ref.path), id = owners.get(ref.path);
    require(label, 'A scene reference is missing from this take.');
    if (ref.media === 'audio') {
      require(id, 'Associate each voice file with a permanent identity.');
      if (!id || !speakers.has(id)) continue;
      require(!voices.has(id), 'Use one voice file per speaking identity.');
      voices.add(id);
      definitions.push(`${label} lends its timbre to ${subject(id!)} (${speakers.get(id!)}).`);
      retention.push(`${label}: reference - borrow the voice timbre and follow the scripted words.`);
    } else if (ref.media === 'video' || !id) {
      definitions.push(`${label} guides ${ref.media === 'video' ? 'background motion' : 'the setting'}.`);
      retention.push(`${label}: weak_reference - retain the scene guidance.`);
    }
  }
  const speech = lines.map(line => {
    const id = line.characterId, language = line.language ?? 'English';
    require(id && cast.has(id), 'Assign every dialogue line to a permanent identity.');
    require(directorText(line.line) && directorText(line.delivery ?? '') && directorLanguage(language), 'Use plain dialogue, delivery and language text.');
    const key = JSON.stringify([id, line.line.normalize('NFC').trim().replace(/\s+/g, ' ')]);
    require(line.line.trim() && !said.has(key), 'Remove empty or duplicate lines for the same speaker.');
    said.add(key);
    return directorDialogue(subject(id!), speakers.get(id!)!, line.delivery?.trim() || 'their own voice', language, line.line);
  });
  const action = (scene.draft ?? scene.text).trim();
  require(action, 'Write a scene description before compiling its prompt.');
  const prompt = directorPrompt(`[Shot 1] ${[scene.entry?.trim(), action, ...triggers, ...speech, scene.exit?.trim()].filter(Boolean).join(' ')}`,
    definitions, `[reference generation${voices.size ? ' + audio reference' : ''}] ${action}`, retention, 'Natural ambience and action sounds.');
  require(Array.from(prompt).length <= 7000, 'The compiled H3 prompt exceeds 7,000 characters.');
  return { prompt, media, refmods };
}
