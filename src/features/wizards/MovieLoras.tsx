import { useI18n } from '../../i18n/I18nProvider';
import { LORA_STRENGTH, LORA_TRIGGER_CHARS, type MovieLora } from '../../lib/movieManifest';
import { modelTriggerWords, type LocalModel } from '../../lib/models';
import type { WizardModel } from '../../lib/wizards';

export const LORA_ROWS = 8;
/** The LoRA list of the whole film or of one scene: choose one to add it, then its strength (0 = off). */
export function MovieLoras({ value, installed, onChange, disabled, none }: { value: readonly MovieLora[]; /** The LoRAs that fit the model. */ installed: readonly WizardModel[]; onChange: (list: MovieLora[]) => void; disabled?: boolean; /** Said when no LoRA fits. */ none: string }) {
  const { t } = useI18n();
  const free = installed.filter(x => !value.some(l => l.name === x.name));
  // CivitAI often lists several words that are alternatives: the first is the main one, the others are shown.
  const wordsOf = (name: string) => { const file = installed.find(x => x.name === name); return file ? modelTriggerWords(file as LocalModel) : []; };
  const fresh = (name: string) => { const trigger = wordsOf(name)[0]?.trim().slice(0, LORA_TRIGGER_CHARS); return { name, ...(trigger ? { trigger } : { trigger: undefined }) }; };
  const patch = (name: string, next: Partial<MovieLora>) => onChange(value.map(x => x.name === name ? { ...x, ...next } : x));
  return <div className="movie-loras">
    {value.map(l => { const file = installed.some(x => x.name === l.name), words = wordsOf(l.name).filter(w => !(l.trigger ?? '').toLowerCase().includes(w.trim().toLowerCase()));
      return <div key={l.name} data-movie-lora={l.name}>
        <div className="wizards-row">
          <select aria-label={t('wizards.movie.shot.loraName')} data-movie-lora-name value={l.name} disabled={disabled} onChange={e => patch(l.name, fresh(e.target.value))}>
            <option value={l.name}>{l.name}{file ? '' : ` — ${t('wizards.movie.shot.loraGone')}`}</option>
            {free.map(x => <option key={x.path} value={x.name}>{x.name}</option>)}
          </select>
          <input type="number" aria-label={t('wizards.movie.shot.loraStrength', { name: l.name })} data-movie-lora-strength min={LORA_STRENGTH[0]} max={LORA_STRENGTH[1]} step={0.05} value={l.strength} disabled={disabled}
            onChange={e => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) patch(l.name, { strength: v }); }}/>
          <button type="button" className="movie-x" data-movie-lora-remove disabled={disabled} aria-label={t('wizards.movie.shot.loraRemove', { name: l.name })} title={t('wizards.movie.shot.loraRemove', { name: l.name })} onClick={() => onChange(value.filter(x => x.name !== l.name))}>✕</button>
        </div>
        <label className="forge-field"><span>{t('wizards.movie.loras.trigger')}</span>
          <input type="text" data-movie-lora-trigger maxLength={LORA_TRIGGER_CHARS} value={l.trigger ?? ''} disabled={disabled} placeholder={t('wizards.movie.loras.triggerNone')} title={t('wizards.movie.loras.triggerHint')} onChange={e => patch(l.name, { trigger: e.target.value || undefined })}/></label>
        {!!words.length && <p className="forge-note" data-movie-lora-words>{t('wizards.movie.loras.words', { words: words.join(', ') })}</p>}
      </div>; })}
    {installed.length ? <select data-movie-lora-add aria-label={t('wizards.movie.shot.loraAdd')} value="" disabled={disabled || !free.length || value.length >= LORA_ROWS} onChange={e => { if (e.target.value) onChange([...value, { ...fresh(e.target.value), strength: 1 }]); }}>
      <option value="">{t('wizards.movie.shot.loraAdd')} …</option>{free.map(x => <option key={x.path} value={x.name}>{x.name}</option>)}
    </select> : <p className="forge-note" data-movie-lora-none>{none}</p>}
  </div>;
}
