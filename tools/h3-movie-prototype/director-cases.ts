import { applySceneEdit, approveScene, captureMockQueue, type compileScene } from '../../src/lib/h3MoviePrototype.ts';
import { fixture, simulatedReply } from './fixture.ts';

type Approved = ReturnType<typeof compileScene>;

const cafe = 'cafe-meeting';

function approvedCase(name: string, project: typeof fixture, scene: string) {
  const approved = approveScene(project, scene);
  return {
    name,
    scene,
    references: (JSON.parse(approved) as Approved).references,
    queue: JSON.parse(captureMockQueue(project, scene, approved)) as Approved['queue'],
  };
}

export function directorCases() {
  const motion = applySceneEdit(fixture, cafe, {
    scene: cafe, field: 'placeRefs',
    value: [{ asset: 'cafe-photo' }, { asset: 'cafe-motion', trimStart: 1.25, trimEnd: 6.5 }],
  }, 'user');
  const speech = simulatedReply(motion, cafe, 'reorder');
  const reorderedSpeech = applySceneEdit(motion, cafe, speech.input, speech.source);
  const reorderedCast = applySceneEdit(reorderedSpeech, cafe, {
    scene: cafe, field: 'cast', value: [...reorderedSpeech.scenes[0].cast].reverse(),
  }, 'user');
  const platform = applySceneEdit(fixture, 'platform-wait', {
    scene: 'platform-wait', field: 'cast.mara.refs', value: [{ asset: 'mara-photo' }],
  }, 'user');
  return [
    approvedCase('cafe', motion, cafe),
    approvedCase('speech-reordered', reorderedSpeech, cafe),
    approvedCase('cast-and-speech-reordered', reorderedCast, cafe),
    approvedCase('platform', platform, 'platform-wait'),
  ];
}
