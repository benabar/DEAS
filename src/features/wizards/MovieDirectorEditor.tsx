import { useState } from 'react';
import { useI18n } from '../../i18n/I18nProvider';
import { assignMovieIdentity, assignMovieRefmod, lockMovieLine, reviseItem, type MovieDialogue, type MovieItem, type MovieManifest } from '../../lib/movieManifest';

type ChangeMovie = (edit: (movie: MovieManifest) => MovieManifest) => void;

export function MovieIdentities({ movie, onChange }: { movie: MovieManifest; onChange: ChangeMovie }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const refmods = [...new Set([...(movie.refmods ?? []), ...movie.items.flatMap(scene => scene.inputs?.refmods ?? [])].map(mod => mod.name))];
  return <details>
    <summary className="forge-note">{t('wizards.movie.identity.cast')}</summary>
    <ul>{movie.cast?.map(person => <li key={person.id}>{person.name}</li>)}</ul>
    {refmods.map(name => <label key={name} className="forge-field"><span>{t('wizards.movie.identity.owner')} · {name}</span>
      <select value={movie.cast?.find(person => person.refmods?.includes(name))?.id ?? ''}
        onChange={event => { const id = event.target.value; onChange(m => assignMovieRefmod(m, name, id || undefined)); }}>
        <option value="">{t('wizards.movie.identity.unassigned')}</option>
        {movie.cast?.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
    </label>)}
    <label className="forge-field"><span>{t('wizards.movie.identity.name')}</span>
      <input data-movie-identity-name maxLength={80} value={name} onChange={event => setName(event.target.value)}/>
    </label>
    <button type="button" className="forge-ghost" data-movie-identity-add disabled={!name.trim() || (movie.cast?.length ?? 0) >= 32}
      onClick={() => {
        const label = name.trim();
        onChange(m => ({ ...m, cast: [...(m.cast ?? []), { id: crypto.randomUUID(), name: label }] }));
        setName('');
      }}>{t('wizards.movie.identity.add')}</button>
  </details>;
}

export function MovieMediaIdentity({ movie, path, onChange }: { movie: MovieManifest; path: string; onChange: ChangeMovie }) {
  const { t } = useI18n();
  if (!movie.cast?.length) return null;
  return <label className="forge-field"><span>{t('wizards.movie.identity.owner')}</span>
    <select data-movie-media-owner value={movie.media?.find(file => file.path === path)?.characterId ?? ''}
      onChange={event => { const id = event.target.value; onChange(m => assignMovieIdentity(m, path, id || undefined)); }}>
      <option value="">{t('wizards.movie.identity.unassigned')}</option>
      {movie.cast.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
    </select>
  </label>;
}

export function MovieDialogueEditor({ movie, scene, onChange }: { movie: MovieManifest; scene: MovieItem; onChange: ChangeMovie }) {
  const { t } = useI18n();
  const lines = scene.dialogue ?? [];
  const edit = (operation: (lines: MovieDialogue[]) => MovieDialogue[]) => onChange(m => {
    const current = m.items.find(item => item.id === scene.id);
    return !current?.scripted || current.locked ? m : reviseItem(m, scene.id, { dialogue: operation(current.dialogue ?? []) });
  });
  const patch = (id: string, value: Partial<MovieDialogue>) => edit(rows => rows.map(line => line.id === id && !line.locked ? { ...line, ...value } : line));
  const move = (id: string, offset: number) => edit(rows => {
    const at = rows.findIndex(line => line.id === id), target = at + offset;
    if (at < 0 || target < 0 || target >= rows.length) return rows;
    const reordered = [...rows];
    [reordered[at], reordered[target]] = [reordered[target], reordered[at]];
    return reordered;
  });
  return <details open={scene.scripted}>
    <summary className="forge-note">{t('wizards.movie.identity.dialogue')}</summary>
    <label className="forge-note movie-check">
      <input type="checkbox" data-movie-scripted checked={!!scene.scripted} disabled={!!scene.locked || lines.some(line => line.locked)}
        onChange={event => {
          const enabled = event.target.checked;
          onChange(m => {
            const current = m.items.find(item => item.id === scene.id);
            if (!current || current.locked || current.dialogue?.some(line => line.locked)) return m;
            return reviseItem(m, scene.id, enabled ? {
              scripted: true, text: current.draft ?? current.text, forged: undefined, draft: undefined, forgedFrom: undefined,
              dialogue: current.dialogue?.map(line => ({ ...line, id: line.id ?? crypto.randomUUID() })),
            } : { scripted: undefined, dialogue: current.dialogue?.filter(line => line.line.trim()) });
          });
        }}/> {t('wizards.movie.identity.enable')}
    </label>
    {scene.scripted && lines.map((line, index) => {
      const id = line.id!;
      const disabled = !!scene.locked || !!line.locked;
      return <div key={id} data-movie-script-line={id}>
        <label className="forge-field"><span>{t('wizards.movie.identity.speaker')}</span>
          <select data-movie-script-speaker value={line.characterId ?? ''} disabled={disabled}
            onChange={event => {
              const person = movie.cast?.find(item => item.id === event.target.value);
              patch(id, { characterId: person?.id, speaker: person?.name ?? line.speaker });
            }}>
            <option value="">{t('wizards.movie.identity.unassigned')}</option>
            {movie.cast?.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </label>
        <label className="forge-field"><span>{t('wizards.movie.identity.language')}</span>
          <input data-movie-script-language maxLength={40} disabled={disabled} value={line.language ?? 'English'} onChange={event => patch(id, { language: event.target.value })}/>
        </label>
        <label className="forge-field"><span>{t('wizards.movie.identity.line')}</span>
          <textarea data-movie-script-words rows={2} maxLength={1000} disabled={disabled} value={line.line} onChange={event => patch(id, { line: event.target.value })}/>
        </label>
        <div className="wizards-row">
          <label className="forge-note movie-check"><input type="checkbox" data-movie-script-lock disabled={scene.locked} checked={!!line.locked}
            onChange={event => { const locked = event.target.checked; onChange(m => lockMovieLine(m, scene.id, id, locked)); }}/> {t('wizards.movie.identity.lock')}</label>
          <button type="button" data-movie-script-up className="forge-ghost" disabled={!!scene.locked || index === 0} onClick={() => move(id, -1)}>{t('wizards.movie.identity.up')}</button>
          <button type="button" data-movie-script-down className="forge-ghost" disabled={!!scene.locked || index === lines.length - 1} onClick={() => move(id, 1)}>{t('wizards.movie.identity.down')}</button>
          <button type="button" data-movie-script-remove className="forge-ghost" disabled={disabled} onClick={() => edit(rows => rows.filter(row => row.id !== id))}>{t('wizards.movie.identity.remove')}</button>
        </div>
      </div>;
    })}
    {scene.scripted && <button type="button" className="forge-ghost" data-movie-script-add disabled={!!scene.locked || !movie.cast?.length || lines.length >= 32}
      onClick={() => {
        const person = movie.cast?.[0];
        if (person) edit(rows => [...rows, { id: crypto.randomUUID(), speaker: person.name, characterId: person.id, line: '', language: 'English' }]);
      }}>{t('wizards.movie.identity.addLine')}</button>}
  </details>;
}
