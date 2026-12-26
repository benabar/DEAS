import type { ReactNode } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { MOVIE_KINDS, type GuideNeed, type GuideStep, type MovieKind, type NeedKey } from '../../lib/movieGuide';

const ICONS: Record<MovieKind, ReactNode> = {
  film: <><path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/></>,
  song: <><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></>,
  media: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 5"/></>,
};
/** The first question of an empty movie: what it is going to be. */
export function MovieKinds({ onPick, hidden }: { onPick: (kind: MovieKind) => void; hidden: boolean }) {
  const { t } = useI18n();
  return <div className="movie-kinds-wrap" data-movie-kinds hidden={hidden}>
    <h4 className="movie-kinds-title">{t('wizards.movie.guide.what')}</h4>
    <p className="forge-note">{t('wizards.movie.guide.whatHint')}</p>
    <div className="movie-kinds">{MOVIE_KINDS.map(k => <button type="button" key={k} className="movie-kind" data-movie-kind={k} onClick={() => onPick(k)}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[k]}</svg>
      <strong>{t(`wizards.movie.guide.kind.${k}`)}</strong><span className="forge-note">{t(`wizards.movie.guide.kind.${k}.hint`)}</span>
    </button>)}</div>
  </div>;
}

/** One of the four steps: open it shows its controls, closed one line says what it holds. Closed content stays mounted, so nothing typed or running is lost. */
export function MovieStep({ n, id, summary, open, done, later, onOpen, children }: { n: number; id: GuideStep; summary: string; open: boolean; done: boolean; /** Its turn has not come yet. */ later: boolean; onOpen: () => void; children: ReactNode }) {
  const { t } = useI18n();
  return <section className={`movie-step${open ? ' is-open' : ''}${done ? ' is-done' : ''}${later && !open ? ' is-later' : ''}`} data-movie-step={id} data-movie-step-done={done || undefined}>
    <h4 className="movie-step-title"><button type="button" className="movie-step-head" data-movie-step-open={id} aria-expanded={open} aria-controls={`movie-step-${id}`} onClick={onOpen}>
      <span className="movie-step-n" aria-hidden="true">{done ? '✓' : n}</span>
      <span className="movie-step-text"><strong>{t(`wizards.movie.guide.step.${id}`)}{done && <span className="movie-sr"> {t('wizards.movie.guide.done')}</span>}</strong><span className="forge-note" data-movie-step-summary>{summary}</span></span>
      {!open && <span className="movie-step-change" aria-hidden="true">{t(done ? 'wizards.movie.guide.change' : 'wizards.movie.guide.show')}</span>}
    </button></h4>
    <div className="movie-step-body" id={`movie-step-${id}`} data-movie-step-body={id} hidden={!open}>{children}</div>
  </section>;
}

const GLYPHS: Record<GuideNeed['state'], string> = { ok: '✓', need: '!', hint: '○', wait: '…' };
/** The checklist: what is there, what is missing and what would only help; each open line has the button that settles it. */
export function MovieNeeds({ needs, text, action }: { needs: readonly GuideNeed[]; text: (key: NeedKey, state: GuideNeed['state']) => string; action: (key: NeedKey, state: GuideNeed['state']) => { label: string; run: () => void } | undefined }) {
  const { t } = useI18n();
  return <ul className="movie-needs" data-movie-needs>{needs.map(({ key, state }) => { const a = action(key, state);
    return <li key={key} className={`is-${state}`} data-movie-need={key} data-state={state}>
      <span className="movie-need-mark" aria-hidden="true">{GLYPHS[state]}</span>
      <span className="movie-need-text"><span className="movie-sr">{t(`wizards.movie.guide.state.${state}`)}: </span>{text(key, state)}</span>
      {a && <button type="button" className={state === 'need' ? 'action-button' : 'movie-link'} data-movie-need-do={key} onClick={a.run}>{a.label}</button>}
    </li>; })}</ul>;
}

export interface MovieMain { id: string; /** The scenes are being made one after another: Stop ends that after the one under way. */ running?: boolean; label: string; run?: () => void; disabled?: boolean; title?: string; /** What is done and what comes next, or what is missing. */ head: string; note?: string; warn?: boolean; progress?: { done: number; total: number } }
/** The one button that always does the next thing, with what it does or what it waits for. */
export function MovieBar({ main, children }: { main: MovieMain; children?: ReactNode }) {
  return <div className="movie-bar" data-movie-bar>
    <div className="movie-bar-text">
      <strong role="status" className={main.warn ? 'is-warn' : ''} data-movie-bar-head>{main.head}</strong>
      {main.note && <span className="forge-note" data-movie-bar-note>{main.note}</span>}
      {main.progress && <progress value={main.progress.done} max={main.progress.total} data-movie-bar-progress/>}
      {children}
    </div>
    <button type="button" className="action-button movie-main" data-movie-main={main.id} data-movie-run={main.id === 'run' || undefined} data-movie-run-stop={main.running || undefined} disabled={main.disabled || !main.run} title={main.title} onClick={main.run}>{main.label}</button>
  </div>;
}
