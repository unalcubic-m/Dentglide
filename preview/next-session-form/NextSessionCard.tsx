import { NotePencil, PencilSimple, Plus } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Field } from '../../src/components/ui';
import { maxAppointmentDuration, type NextSession } from '../../src/domain/model';
import { errorMessage } from '../../src/i18n';
import './card.css';

type Props = {
  saved?: NextSession;
  open: boolean;
  presets: readonly number[];
  onOpen: () => void;
  onDismiss: () => void;
  onSave: (plan: NextSession) => Promise<void>;
};

export function SessionEditor({ saved, presets, onDismiss, onSave }: Omit<Props, 'open' | 'onOpen'>) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [purpose, setPurpose] = useState(saved?.purpose ?? '');
  const [choice, setChoice] = useState<number | 'custom' | undefined>(() => {
    if (saved) return presets.includes(saved.durationMinutes) ? saved.durationMinutes : 'custom';
  });
  const [custom, setCustom] = useState(choice === 'custom' ? String(saved?.durationMinutes) : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const headingId = useId();
  const durationName = useId();
  const showCustomMinutes = choice === 'custom';

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    heading.current?.closest('section')?.scrollIntoView({ block: 'nearest' });
  }, [showCustomMinutes]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || choice === undefined) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave({ purpose: purpose.trim(), durationMinutes: choice === 'custom' ? Number(custom) : choice });
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Try again.'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <section className="panel next-session-card" aria-labelledby={headingId}>
    <header className="next-session-heading">
      <span className="compact-row-icon"><NotePencil size={19} aria-hidden /></span>
      <h2 id={headingId} ref={heading} tabIndex={-1}>Sonraki seans</h2>
    </header>
    <form className="next-session-editor" onSubmit={submit}>
      <Field label="Seansın amacı">
        <input type="text" value={purpose} onChange={event => setPurpose(event.target.value)} required
          maxLength={255} pattern={'.*\\S.*'} placeholder="Örn. Altyapı provası" disabled={busy} />
      </Field>
      <fieldset className="next-session-duration" disabled={busy}>
        <legend>Tahmini süre</legend>
        <div className="next-session-choices">
          {presets.map(minutes => <label className="next-session-choice" key={minutes}>
            <input type="radio" name={durationName} className="visually-hidden" checked={choice === minutes}
              value={minutes} onChange={() => setChoice(minutes)} required />
            <span>{minutes} dk</span>
          </label>)}
          <label className="next-session-choice">
            <input type="radio" name={durationName} className="visually-hidden" checked={choice === 'custom'}
              value="custom" onChange={() => setChoice('custom')} required />
            <span>Özel</span>
          </label>
        </div>
        {showCustomMinutes && <Field label="Süre (dakika)">
          <input type="number" inputMode="numeric" min={1} max={maxAppointmentDuration} step={1} required
            value={custom} onChange={event => setCustom(event.target.value)} />
        </Field>}
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="next-session-actions">
        <button type="button" className="text-button" disabled={busy} onClick={onDismiss}>
          {saved ? 'Vazgeç' : 'Şimdilik atla'}
        </button>
        <button className="button" type="submit" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      </div>
    </form>
  </section>;
}

export default function NextSessionCard({ open, onOpen, ...props }: Props) {
  const id = useId();
  if (open) return <SessionEditor {...props} />;
  if (!props.saved) return <div className="panel next-session-card">
    <button type="button" className="text-button next-session-add" onClick={onOpen}>
      <Plus size={18} aria-hidden />Sonraki seans ekle
    </button>
  </div>;

  return <section className="panel next-session-card next-session-saved" aria-labelledby={id}>
    <div>
      <h2 id={id}>Sonraki seans</h2>
      <p>{props.saved.purpose} · <span>{props.saved.durationMinutes} dk</span></p>
    </div>
    <button type="button" className="text-button" onClick={onOpen}>
      <PencilSimple size={16} aria-hidden />Düzenle
    </button>
  </section>;
}
