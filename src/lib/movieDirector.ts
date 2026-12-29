import { applyRefPrefill } from './h3Prompt.ts';
import { MOVIE_LIMITS, mediaRoleText, sceneLoras, sceneFamily, songMode, hasMovieCast, movieCast, mediaRef, type MovieItem, type MovieManifest, type SceneRefMod } from './movieManifest.ts';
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
  refs: WizardHandoff['videoRefs'], mods: WizardHandoff['refmods'], effectiveSeconds: number, projectSubjects = false,
): MovieDirectorTake | undefined {
  if (!scene.scripted) return;
  const require = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
  };
  const identities = movieCast(movie);
  const modOwners = new Map(identities.flatMap(person => (person.refmods ?? []).map(name => [name, person.id] as const)));
  const cast = new Map(identities.map(person => [person.id, person.name]));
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
  const numbering = projectSubjects ? [...cast.keys()] : actors;
  const subject = (id: string) => `<Subject ${numbering.indexOf(id) + 1}>`;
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

/** Existing manually structured scenes retain their authored workflow. A cast opts an H3 film into bound Forge. */
export const boundDirector = (movie: MovieManifest, scene: MovieItem) =>
  scene.kind === 'segment' && !scene.scripted && !sceneFamily(movie, scene) && !songMode(movie) && hasMovieCast(movie);

export function directorInputs(movie: MovieManifest, scene: MovieItem): { scene: MovieItem; mods: SceneRefMod[] } {
  const people = movieCast(movie), pool = movie.media ?? [];
  if (scene.inputs?.first || scene.inputs?.last || scene.inputs?.source) {
    throw new Error('A cast-bound REF2VA scene needs references. Change the frame or source role on its media tile.');
  }
  const owner = new Map(pool.map(file => [file.path, file.characterId]));
  const names = new Map(people.map(person => [person.id, person.name]));
  const speakerKey = (name: string) => name.normalize('NFC').trim().toLowerCase();
  const lines = (scene.dialogue ?? []).map((line, n) => {
    const matches = people.filter(person => speakerKey(person.name) === speakerKey(line.speaker));
    const id = line.characterId ?? (matches.length === 1 ? matches[0].id : undefined);
    if ((!line.voiceover && !id) || (id && (!names.has(id) || speakerKey(names.get(id)!) !== speakerKey(line.speaker)))) {
      throw new Error(`Dialogue line ${n + 1} needs an unambiguous permanent speaker identity.`);
    }
    return { ...line, id: line.id ?? `line-${n + 1}`, characterId: id };
  });
  const selected = scene.inputs?.refs ?? [];
  for (const ref of selected) {
    const file = pool.find(file => file.path === ref.path);
    if (!file || file.media !== ref.media) throw new Error('A scene reference is missing from its media tiles or has changed kind.');
    if (file.characterId && (file.label === 'place' || ref.label === 'place')) {
      throw new Error('A setting reference cannot be owned by a character. Review its media tile.');
    }
  }
  const pictured = selected.filter(ref => ref.media !== 'audio').flatMap(ref => owner.get(ref.path) ?? []);
  const speakers = new Set(lines.flatMap(line => !line.voiceover && line.characterId ? [line.characterId] : []));
  const active = new Set([...(scene.activeCast ?? pictured), ...speakers]);
  if ([...active].some(id => !names.has(id)) || (scene.activeCast && [...pictured, ...speakers].some(id => !scene.activeCast!.includes(id)))) {
    throw new Error('The active cast conflicts with a character reference tile.');
  }
  const speaking = new Set(lines.flatMap(line => line.characterId ?? []));
  const refs = selected.filter(ref => {
    if (ref.media !== 'audio') return true;
    const id = owner.get(ref.path);
    if (!id) throw new Error('Assign the selected voice reference to a character on its tile.');
    return speaking.has(id);
  });
  for (const person of people) {
    if (!active.has(person.id) || person.refmods?.length || pictured.includes(person.id)) continue;
    const visuals = pool.filter(file => file.characterId === person.id && file.media !== 'audio' && file.label !== 'place');
    if (visuals.length !== 1) throw new Error(`Choose one visual reference tile or a RefMod for ${person.name}.`);
    refs.push(mediaRef(visuals[0]));
  }
  for (const id of speaking) {
    const local = refs.filter(ref => ref.media === 'audio' && owner.get(ref.path) === id);
    if (local.length > 1) throw new Error(`Multiple voice tiles are selected for ${names.get(id)}.`);
    if (local.length) continue;
    const available = pool.filter(file => file.media === 'audio' && file.characterId === id && file.label !== 'place');
    if (available.length === 1) refs.push(mediaRef(available[0]));
    else if (speakers.has(id) || available.length > 1) throw new Error(`Choose one voice tile for ${names.get(id)}.`);
  }
  const stable = refs.map(ref => {
    const file = pool.find(file => file.path === ref.path);
    const duration = ref.media === 'image' ? undefined : file?.sourceDuration ?? ref.sourceDuration;
    return duration === undefined ? ref : { ...ref, sourceDuration: duration };
  }).sort((a, b) => ['image','video','audio'].indexOf(a.media) - ['image','video','audio'].indexOf(b.media));
  const known = movie.identityRefmods ?? [...scene.inputs?.refmods ?? [], ...movie.refmods ?? []];
  const owners = new Map(people.flatMap(person => (person.refmods ?? []).map(name => [name, person.id] as const)));
  for (const r of [...(scene.inputs?.refmods ?? []), ...(movie.refmods ?? [])]) {
    if (!owners.has(r.name)) throw new Error('Link the selected RefMod to a permanent character identity before forging.');
  }
  const mods = people.filter(person => active.has(person.id)).flatMap(person => (person.refmods ?? []).map(name => {
    const row = known.find(entry => entry.name === name);
    if (!row?.kinds?.length) throw new Error(`RefMod for ${person.name} is absent from the live library or has no readable kinds.`);
    const setting = scene.inputs?.refmods?.find(entry => entry.name === name) ?? movie.refmods?.find(entry => entry.name === name);
    return setting ? { ...setting, kinds: row.kinds } : row;
  }));
  return { scene: { ...scene, scripted: true, draft: undefined, text: scene.draft ?? scene.text,
    inputs: { refs: stable, refmods: mods }, dialogue: lines,
    scriptShots: scene.scriptShots ?? [{ id: 'opening', at: 0, characters: [...active], action: scene.draft ?? scene.text }] }, mods };
}

const h3Sections = ['subject_definitions', 'summary', 'retention_analysis', 'detailed_description', 'overall_soundscape', 'non_diegetic_music'];
function sections(text: string) {
  const matches = [...text.matchAll(/^([a-z_]+):[ \t]*(?:\r?\n)?/gm)].filter(match => h3Sections.includes(match[1]));
  if (matches[0]?.index !== 0 || matches.map(match => match[1]).join() !== h3Sections.join()) {
    throw new Error('Prompt Forge must return the six ordered Director sections.');
  }
  return matches.map((match, n) => text.slice(match.index + match[0].length, matches[n + 1]?.index ?? text.length).trim());
}
const utterances = (text: string) => [...text.matchAll(/(<Subject \d+>|Off-screen voice of [^<\n]+?|Voice-over) \((S\d+)\)[^<>\n]*?<d>([^<>]*)<\/d>/g)];
const cleanWords = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Validate Forge's authored text in place. The approved string is sent verbatim. */
export function validateBoundPrompt(prompt: string, take: MovieDirectorTake, seconds: number): void {
  if (Array.from(prompt).length > 7000 || /(?:```|~~~|===SEGMENT:)/i.test(prompt)) throw new Error('Prompt Forge returned an oversized prompt or leftover formatting markers.');
  const fields = sections(prompt), expected = sections(take.prompt);
  if (fields.some(value => !value)) throw new Error('Prompt Forge left a Director section empty.');
  const definitions = new Set(fields[0].split(/\r?\n/).map(line => line.trim()));
  const required = expected[0].split('\n');
  if (definitions.size !== required.length || required.some(line => !definitions.has(line))) {
    throw new Error('Prompt Forge changed a Subject, reference or speaker binding in subject_definitions.');
  }
  const allowed = new Set(take.prompt.match(/<(?:Subject|Picture|Video|Audio|RefMod) \d+>/g) ?? []);
  take.refmods.forEach(row => allowed.add(`<RefMod ${row.slot}>`));
  for (const tag of prompt.match(/<[^<>\n]*>/g) ?? []) {
    if (tag !== '<d>' && tag !== '</d>' && !allowed.has(tag)) throw new Error(`Prompt Forge used an unknown or inactive Director alias ${tag.slice(0, 60)}.`);
  }
  const known = utterances(expected[3]), written = utterances(fields[3]);
  const speakerIds = new Set(known.map(line => line[2]));
  if ((prompt.match(/\(S\d+\)/g) ?? []).some(id => !speakerIds.has(id.slice(1, -1)))) {
    throw new Error('Prompt Forge used an unknown speech ID.');
  }
  const tags = prompt.match(/<\/?d>/g)?.length ?? 0;
  if (tags !== known.length * 2 || written.length !== known.length || known.some((line, n) => line[1] !== written[n][1] ||
    line[2] !== written[n][2] || line[3] !== written[n][3])) throw new Error('Prompt Forge changed, duplicated or left a spoken line without its approved Subject and speech ID.');
  const outside = cleanWords(prompt.replace(/<d>[^<>]*<\/d>/g, ''));
  for (const line of known) {
    const words = cleanWords(line[3].replace(/^\[[^\]]+\]\s*/, ''));
    const escaped = words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(String.raw`(?<![\p{L}\p{N}])${escaped}(?![\p{L}\p{N}])`, 'iu').test(outside)) {
      throw new Error('Prompt Forge repeated a spoken line outside its dialogue tag.');
    }
  }
  const cuts = (text: string) => [...text.matchAll(/\[Shot\s+(\d+)\]\s*(?:At\s+(\d+):(\d+(?:\.\d+)?))?/gi)];
  const shots = cuts(fields[3]), lockedCuts = cuts(expected[3]);
  let previous = 0;
  if (!shots.length || shots.some((shot, n) => {
    const time = shot[2] === undefined ? 0 : Number(shot[2]) * 60 + Number(shot[3]);
    const invalid = Number(shot[1]) !== n + 1 || (n ? time <= previous || time >= seconds : time !== 0);
    previous = time;
    return invalid;
  })) throw new Error('Prompt Forge returned missing, unordered or out-of-range internal shot times.');
  // REF2VA allows an opening line of visual style before [Shot 1], never a spoken clause.
  const preamble = fields[3].slice(0, shots[0].index);
  if (/<\/?d>|\(\s*S\d+\s*(?:,\s*S\d+\s*)*\)/i.test(preamble)) {
    throw new Error('Prompt Forge put dialogue or a speech ID before [Shot 1].');
  }
  if (lockedCuts.length > 1 && (shots.length !== lockedCuts.length || lockedCuts.some((shot, n) => {
    const dialogueAt = (text: string, marks: typeof shots) => utterances(text.slice(marks[n].index, marks[n + 1]?.index)).map(line => line[0]);
    return shot[2] !== shots[n][2] || shot[3] !== shots[n][3] ||
      JSON.stringify(dialogueAt(expected[3], lockedCuts)) !== JSON.stringify(dialogueAt(fields[3], shots));
  }))) throw new Error('Prompt Forge changed a locked internal shot time or moved its dialogue.');
}
