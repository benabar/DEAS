import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/600.css';
import { applySceneEdit, approveScene, captureMockQueue, compileScene, reopenProject, setLock } from '../../src/lib/h3MoviePrototype.ts';
import { fixture, simulatedReply, type Simulation } from './fixture.ts';

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, content?: string) => {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  return node;
};
const get = <E extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as E;
const storageKey = 'deas.h3-movie-prototype.station-cafe.v1';
let project = structuredClone(fixture);
let selected = fixture.scenes[0].id;
let approval: string | null = null;

function note(operation: string, detail: string, error = false) {
  const status = get('status');
  status.textContent = `${operation} · ${detail}`;
  status.dataset.error = String(error);
}
function run(operation: string, work: () => void) {
  try {
    work();
    return true;
  } catch (error) {
    note(operation, error instanceof Error ? error.message : String(error), true);
    return false;
  }
}
function invalidate() {
  approval = null;
  get('capture-details').hidden = true;
  get('approve').textContent = 'Approve inputs';
}
function fingerprint() {
  return approveScene(project, selected);
}
function button(label: string, click: () => void) {
  const node = element('button', label);
  node.type = 'button';
  node.onclick = click;
  return node;
}
function tile(name: string, detail: string, active: boolean) {
  const node = element('article');
  node.className = 'tile';
  node.dataset.active = String(active);
  node.append(element('strong', name), element('small', detail));
  return node;
}
function refCount(owner: string) {
  const count = project.assets.filter(asset => asset.owner === owner).length;
  return `${count} ${count === 1 ? 'ref' : 'refs'}`;
}

function render() {
  const scene = project.scenes.find(item => item.id === selected)!;
  const compiled = compileScene(project, selected);
  const place = project.places.find(item => item.id === scene.place)!;
  get('characters').replaceChildren(...project.characters.map(person =>
    tile(person.name, `${person.personality} · ${refCount(person.id)}`,
      scene.cast.some(actor => actor.character === person.id))));
  get('places').replaceChildren(...project.places.map(place =>
    tile(place.name, refCount(place.id), place.id === scene.place)));
  get('scenes').replaceChildren(...project.scenes.map(item => {
    const choice = button(item.title, () => {
      selected = item.id;
      invalidate();
      note('Scene', item.title);
      render();
    });
    if (item.id === selected) choice.setAttribute('aria-current', 'true');
    return choice;
  }));
  get('duration').textContent = `${place.name} / ${scene.frames} frames / ${(scene.frames / 24).toFixed(2)} s`;
  get('scene-title').textContent = scene.title;
  get('story').textContent = scene.action;
  get('shots').replaceChildren(...scene.shots.map((shot, i) => {
    const card = element('article');
    const field = `shots.${shot.id}.camera`;
    const camera = element('input');
    const name = `Shot ${i + 1} camera`;
    camera.setAttribute('aria-label', name);
    camera.value = shot.camera;
    camera.readOnly = scene.locks.includes(field);
    camera.onchange = () => {
      const updated = run('Camera', () => {
        const was = fingerprint();
        project = applySceneEdit(project, selected, { scene: selected, field, value: camera.value }, 'user');
        if (fingerprint() !== was) invalidate();
        note('Camera', 'Updated');
        render();
      });
      if (!updated) camera.value = shot.camera;
    };
    const row = element('label', 'Lock camera');
    const lock = element('input');
    lock.type = 'checkbox';
    lock.checked = camera.readOnly;
    lock.setAttribute('aria-label', `Lock ${name.toLowerCase()}`);
    lock.onchange = () => run('Camera lock', () => {
      project = setLock(project, selected, field, lock.checked);
      note('Camera lock', lock.checked ? 'Enabled' : 'Released');
      render();
    });
    row.prepend(lock);
    card.append(element('h3', `Shot ${i + 1} · ${shot.at.toFixed(2)} s`), camera, row);
    if (shot.lines.length) {
      const dialogue = element('ul');
      for (const line of shot.lines) {
        const name = project.characters.find(person => person.id === line.speaker)!.name;
        const locked = scene.locks.includes(`shots.${shot.id}.lines.${line.id}.words`);
        dialogue.append(element('li', `${name} · ${line.words}${locked ? ' · locked' : ''}`));
      }
      card.append(dialogue);
    }
    return card;
  }));
  get('prompt').textContent = compiled.queue.positivePrompt;
  get('references').replaceChildren(...compiled.references.map(ref => {
    const item = element('li');
    const owner = [...project.characters, ...project.places].find(entity => entity.id === ref.owner)!;
    item.append(element('strong', `${ref.label} ${owner.name}`), element('small', ref.file),
      ...(ref.trimEnd === undefined ? [] : [element('small', `${ref.trimStart}–${ref.trimEnd} s`)]));
    return item;
  }));
  get<HTMLButtonElement>('capture').disabled = approval === null;
  get('approve').textContent = approval === null ? 'Approve inputs' : 'Inputs approved';
  get('simulations').replaceChildren(...(
    [
      ['camera', 'Camera proposal'], ['picture', 'Swap picture'], ['voice', 'Swap voice'], ['refmod', 'Swap RefMod'],
      ['missing', 'Missing asset'], ['duplicate', 'Duplicate line'], ['reorder', 'Reverse speaking order'],
      ['absent', 'Absent character'], ['other-scene', 'Wrong scene'],
    ] as [Simulation, string][]
  ).map(([scenario, label]) => {
    const node = button(label, () => run(label, () => {
      const previous = fingerprint();
      const { source, input } = simulatedReply(project, selected, scenario);
      project = applySceneEdit(project, selected, input, source);
      if (fingerprint() !== previous) invalidate();
      note(label, 'Applied');
      render();
    }));
    const sceneForCase = scenario === 'absent' ? 'platform-wait' : 'cafe-meeting';
    node.disabled = !['camera', 'other-scene'].includes(scenario) && selected !== sceneForCase;
    return node;
  }));
}

get('approve').onclick = () => run('Approval', () => {
  approval = fingerprint();
  note('Approval', 'Prompt and ordered references approved');
  render();
});
get('capture').onclick = () => run('Capture', () => {
  if (approval === null) return;
  get('captured').textContent = JSON.stringify(JSON.parse(captureMockQueue(project, selected, approval)), null, 2);
  const details = get<HTMLDetailsElement>('capture-details');
  details.hidden = false;
  details.open = true;
  note('Capture', 'Approved inputs captured locally');
});
get('save').onclick = () => run('Save project', () => {
  localStorage.setItem(storageKey, JSON.stringify({ project, selected, approval }));
  note('Save project', 'Saved in this browser');
});
get('reopen').onclick = () => run('Reopen project', () => {
  const saved = localStorage.getItem(storageKey);
  if (!saved) throw new Error('Save the fixture first.');
  const state = JSON.parse(saved);
  const restored = reopenProject(JSON.stringify(state.project));
  // Validate the active scene and any saved approval before changing the current project.
  const exact = approveScene(restored, state.selected);
  project = restored;
  selected = state.selected;
  invalidate();
  approval = state.approval === exact ? exact : null;
  note('Reopen project', 'Saved scene and locks restored');
  render();
});
render();
