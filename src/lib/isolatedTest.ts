/** Read-only launch metadata injected by the native test-profile builder. */
export interface IsolatedTest {
  root: string;
  webview: string;
  endpoint: string | null;
  imported: string | null;
  model: string | null;
  replay: boolean;
  liveAuthoring?: boolean;
  media?: { path: string; media: 'image' | 'audio' | 'video' }[];
}

export const isolatedTest = (): IsolatedTest | undefined =>
  typeof window === 'undefined' ? undefined : (window as Window & { __DEAS_ISOLATED_TEST__?: IsolatedTest }).__DEAS_ISOLATED_TEST__;
