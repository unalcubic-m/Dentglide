import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Field, value } from '../components/ui';
import { maxAppointmentDuration } from '../domain/model';
import { errorMessage, t } from '../i18n';

export default function NextSessionPrompt({ onSave, onSkip }: {
  onSave: (purpose: string, minutes: number) => Promise<void>;
  onSkip: () => void;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = sheet.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    let active = true;
    const listener = CapacitorApp.addListener('backButton', () => {
      if (active && !saving.current) onSkip();
    }).catch(() => undefined);
    return () => {
      active = false;
      void listener.then(handle => handle?.remove()).catch(() => undefined);
    };
  }, [onSkip]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const data = new FormData(event.currentTarget);
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave(value(data, 'purpose'), Number(value(data, 'minutes')));
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Try again.'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <dialog ref={sheet} className="booking-sheet visit-outcome-sheet" aria-labelledby={heading} onCancel={event => {
    event.preventDefault();
    if (!saving.current) onSkip();
  }}>
    <header className="booking-sheet-header"><h2 id={heading}>{t('Next session')}</h2></header>
    <form className="booking-sheet-content" onSubmit={save}>
      <div className="note-details-fields">
        <Field label={t('Session purpose')}>
          <input name="purpose" type="text" required maxLength={255} pattern={'.*\\S.*'} disabled={busy} />
        </Field>
        <Field label={t('Duration (minutes)')}>
          <input name="minutes" type="number" inputMode="numeric" required min={1} max={maxAppointmentDuration} step={1} disabled={busy} />
        </Field>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="booking-offer-actions">
        <button type="submit" className="button" disabled={busy}>{busy ? t('Saving…') : t('Save')}</button>
        <button type="button" className="button secondary" disabled={busy} onClick={onSkip}>{t('Skip')}</button>
      </div>
    </form>
  </dialog>;
}
