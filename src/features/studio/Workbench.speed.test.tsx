import { evidence, h3VideoFiles, heldJob, videoEvidence } from './Workbench.testHarness';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Workbench } from './Workbench';
import { I18nProvider } from '../../i18n/I18nProvider';
import { checkRecipePrerequisites } from '../../lib/recipePrerequisites';
import { scanModels } from '../../lib/models';
import { runWorkbenchJob } from '../../lib/jobs';
import { captureStudioSettings } from '../../lib/preferences';

const props = { endpoint: evidence.baseUrl, roots: { models: '/m' } };
const pref = (key: string, value: unknown) => localStorage.setItem(`deas.pref.studio.run.${key}`, JSON.stringify(value));
const choice = () => document.querySelector<HTMLSelectElement>('[data-speed]')!;
const note = () => document.querySelector('[data-speed-note]')?.textContent ?? '';
const planned = () => JSON.parse(document.querySelector('[data-plan-intent]')!.textContent!);
async function mount(nodes: string[], beginner = false) {
  pref('pipeline', 't2v'); pref('steps', 8); pref('sampler', 'euler'); pref('scheduler', 'simple'); pref('width', 1344); pref('height', 768); pref('resolution', 'fixed');
  vi.mocked(scanModels).mockResolvedValue(h3VideoFiles());
  vi.mocked(checkRecipePrerequisites).mockResolvedValue({ ...videoEvidence, allowlist: { ...videoEvidence.allowlist, nodes: [...videoEvidence.allowlist.nodes, ...nodes] } });
  vi.mocked(runWorkbenchJob).mockResolvedValue(heldJob('speed', 'queued', evidence.baseUrl));
  const view = render(<I18nProvider><Workbench {...props} beginner={beginner}/></I18nProvider>);
  await waitFor(() => expect(choice()).not.toBeNull());
  return view;
}
const both = ['BlockSparseAttention', 'DEAS_OverdriveGrow'];

test('Overdrive goes into the video, the plan and the saved settings', async () => {
  const view = await mount(both);
  // MiniMax H3 starts with Fast.
  expect(choice().value).toBe('fast'); expect(note()).toContain('less time, nearly the same quality');
  fireEvent.change(choice(), { target: { value: '' } });
  expect(note()).toBe('');
  fireEvent.change(choice(), { target: { value: 'overdrive' } });
  await waitFor(() => expect(note()).toContain('The first 3 steps run at 896 × 512'));
  expect(captureStudioSettings()['studio.run.options']).toMatchObject({ speed: 'overdrive' });
  view.rerender(<I18nProvider><Workbench {...props} planVisible/></I18nProvider>);
  await waitFor(() => expect(planned().options).toEqual({ speed: 'overdrive' }));
  expect(document.querySelector('[data-plan-speed]')?.textContent).toContain('896 × 512');
});
test('between turbo and long schedules Fast is kept, from 20 steps the cache joins', async () => {
  await mount(both);
  fireEvent.change(choice(), { target: { value: 'overdrive' } });
  const steps = document.querySelector<HTMLInputElement>('[data-num="steps"]')!;
  fireEvent.change(steps, { target: { value: '15' } }); fireEvent.blur(steps);
  await waitFor(() => expect(note()).toBe('Fast is used: Overdrive works up to 10 steps and from 20 steps on.'));
  fireEvent.change(steps, { target: { value: '30' } }); fireEvent.blur(steps);
  await waitFor(() => expect(note()).toContain('skips steps that change little'));
});
test.each([[[], undefined, 'Upgrade it under Backend'], [['BlockSparseAttention'], { speed: 'fast' }, 'restart the backend once']] as const)('a backend with %j sends only what it can run', async (nodes, options, text) => {
  const view = await mount([...nodes]);
  fireEvent.change(choice(), { target: { value: 'overdrive' } });
  await waitFor(() => expect(note()).toContain(text));
  view.rerender(<I18nProvider><Workbench {...props} planVisible/></I18nProvider>);
  await waitFor(() => expect(document.querySelector('[data-plan-intent]')).not.toBeNull());
  expect(planned().options).toEqual(options);
});
test('Beginner offers the same choice', async () => {
  await mount(both, true);
  expect([...choice().options].map(o => o.value)).toEqual(['', 'fast', 'overdrive']);
});
test('the default is sent only to a backend that has the node, and Normal stays Normal', async () => {
  const view = await mount(both);
  view.rerender(<I18nProvider><Workbench {...props} planVisible/></I18nProvider>);
  await waitFor(() => expect(planned().options).toEqual({ speed: 'fast' }));
  view.rerender(<I18nProvider><Workbench {...props}/></I18nProvider>);
  fireEvent.change(choice(), { target: { value: '' } });
  view.rerender(<I18nProvider><Workbench {...props} planVisible/></I18nProvider>);
  await waitFor(() => expect(planned()).not.toHaveProperty('options'));
});
test('an old backend runs MiniMax H3 at normal speed', async () => {
  const view = await mount([]);
  view.rerender(<I18nProvider><Workbench {...props} planVisible/></I18nProvider>);
  await waitFor(() => expect(document.querySelector('[data-plan-intent]')).not.toBeNull());
  expect(planned()).not.toHaveProperty('options');
});
