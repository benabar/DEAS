import type { Project } from '../../src/lib/h3MoviePrototype.ts';

export const fixture: Project = {
  version: 1, id: 'station-cafe',
  characters: [
    { id: 'mara', name: 'Mara', appearance: 'a woman with a dark blunt bob', personality: 'observant and reserved', voice: 'a soft, low voice' },
    { id: 'theo', name: 'Théo', appearance: 'a man with short curls and round glasses', personality: 'direct and impatient', voice: 'a bright, clipped voice' },
    { id: 'ines', name: 'Inès', appearance: 'a waitress with a long braid', personality: 'alert and matter-of-fact', voice: 'a clear, measured voice' },
  ],
  places: [{ id: 'cafe', name: 'the station café' }, { id: 'platform', name: 'the station platform' }],
  assets: [
    { id: 'mara-photo', owner: 'mara', kind: 'image', file: 'deas-inputs/mara.jpg' },
    { id: 'theo-photo', owner: 'theo', kind: 'image', file: 'deas-inputs/theo.jpg' },
    { id: 'ines-photo', owner: 'ines', kind: 'image', file: 'deas-inputs/ines.jpg' },
    { id: 'mara-voice', owner: 'mara', kind: 'audio', file: 'deas-inputs/mara.wav', seconds: 8 },
    { id: 'theo-voice', owner: 'theo', kind: 'audio', file: 'deas-inputs/theo.wav', seconds: 8 },
    { id: 'ines-voice', owner: 'ines', kind: 'audio', file: 'deas-inputs/ines.wav', seconds: 6 },
    { id: 'mara-mod', owner: 'mara', kind: 'refmod', file: 'fixture-mara', strength: 0.8 },
    { id: 'theo-mod', owner: 'theo', kind: 'refmod', file: 'fixture-theo', strength: 0.8 },
    { id: 'cafe-photo', owner: 'cafe', kind: 'image', file: 'deas-inputs/cafe.jpg' },
    { id: 'platform-photo', owner: 'platform', kind: 'image', file: 'deas-inputs/platform.jpg' },
    { id: 'cafe-motion', owner: 'cafe', kind: 'video', file: 'deas-inputs/cafe-motion.mp4', seconds: 8, fps: 24 },
  ],
  scenes: [
    {
      id: 'cafe-meeting', title: 'Au café', place: 'cafe', placeRefs: [{ asset: 'cafe-photo' }], frames: 192,
      look: 'Live-action drama in soft window light', action: 'Mara finds a ticket as Théo goes to leave',
      soundscape: 'Cups clink and rain taps the windows.',
      cast: [
        { character: 'mara', outfit: 'a navy raincoat', expression: 'thoughtful', placement: 'at the window',
          refs: [{ asset: 'mara-photo' }, { asset: 'mara-voice', trimStart: 1, trimEnd: 5 }, { asset: 'mara-mod' }] },
        { character: 'theo', outfit: 'a grey blazer', expression: 'tense', placement: 'beside the table',
          refs: [{ asset: 'theo-photo' }, { asset: 'theo-voice', trimEnd: 4 }, { asset: 'theo-mod' }] },
        { character: 'ines', outfit: 'a white shirt and black apron', expression: 'alert', placement: 'by the aisle',
          refs: [{ asset: 'ines-photo' }, { asset: 'ines-voice', trimEnd: 3 }] },
      ],
      shots: [
        { id: 'wide', at: 0, camera: 'The camera pushes slowly toward the table', action: 'Théo takes his coat',
          visible: ['mara', 'theo'], lines: [
            { id: 'depart', speaker: 'theo', language: 'French', words: 'Le train part sans nous.' },
            { id: 'ticket', speaker: 'mara', language: 'French', words: 'Attends, regarde ce billet.' },
          ] },
        { id: 'aisle', at: 4.5, camera: 'The camera holds on the aisle', action: 'Inès sets down the cups',
          visible: ['ines', 'mara'], lines: [{ id: 'plat', speaker: 'ines', language: 'French', words: 'Le quai a changé.' }] },
      ],
      locks: ['action', 'shots.wide.lines.ticket.words'],
    },
    {
      id: 'platform-wait', title: 'Sur le quai', place: 'platform', placeRefs: [{ asset: 'platform-photo' }], frames: 124,
      look: 'Live-action drama in cool evening light', action: 'Mara searches the platform',
      soundscape: 'Water drips from the canopy.',
      cast: [{ character: 'mara', outfit: 'a navy raincoat', expression: 'worried', placement: 'under the canopy',
        refs: [{ asset: 'mara-photo' }, { asset: 'mara-mod' }] }],
      shots: [{ id: 'platform', at: 0, camera: 'The camera pans slowly left', action: 'Mara scans the empty track',
        visible: ['mara'], lines: [] }],
      locks: ['cast.mara.outfit'],
    },
  ],
};

export type Simulation = 'camera' | 'picture' | 'voice' | 'refmod' | 'missing' | 'duplicate' | 'reorder' | 'absent' | 'other-scene';

export function simulatedReply(project: Project, sceneId: string, scenario: Simulation): { source: 'planner' | 'user'; input: unknown } {
  const café = project.scenes.find(scene => scene.id === 'cafe-meeting')!;
  const wide = café.shots.find(shot => shot.id === 'wide')!;
  const proposal = (scene: string, field: string, value: unknown, source: 'planner' | 'user' = 'planner') => ({ source, input: { scene, field, value } });
  switch (scenario) {
    case 'camera': {
      const shot = project.scenes.find(scene => scene.id === sceneId)!.shots[0];
      return proposal(sceneId, `shots.${shot.id}.camera`, 'The camera holds a static medium shot');
    }
    case 'duplicate': return proposal(café.id, 'shots.wide.lines', [...wide.lines, { ...wide.lines[0], id: 'duplicate' }]);
    case 'reorder': return proposal(café.id, 'shots.wide.lines', [...wide.lines].reverse());
    case 'absent': return proposal('platform-wait', 'shots.platform.visible', ['mara', 'ines']);
    case 'other-scene': return proposal(sceneId === café.id ? 'platform-wait' : café.id, 'soundscape', 'A bell rings.');
    default: {
      const source = scenario === 'missing' ? 'missing-photo' : `theo-${scenario === 'picture' ? 'photo' : scenario === 'refmod' ? 'mod' : 'voice'}`;
      // These simulate a bad media import at the trusted-editor boundary. The planner is refused earlier.
      return proposal(café.id, 'cast.mara.refs', [{ asset: source }], 'user');
    }
  }
}
