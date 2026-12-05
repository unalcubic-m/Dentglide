import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { NotePencil } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Field, PageHeader } from '../components/ui';
import type { BookingDurations } from '../domain/booking-durations';
import type { NextSession } from '../domain/model';
import { defaultNextSessionDuration, type patientNextSession } from '../domain/next-sessions';
import { errorMessage, t } from '../i18n';
import { BookingDurationPicker } from './BookingDurationPicker';
import './next-session-form.css';

type EditorProps = {
  settings: BookingDurations;
  saved?: NextSession;
  hasBooking?: boolean;
  patientDefaultDuration?: number;
  onSave: (plan: NextSession) => Promise<void>;
  onDismiss: () => void;
};

export function NextSessionPage({ name, back, session, onSave, ...props }: Omit<EditorProps, 'saved' | 'onSave'> & {
  name: string; back: string; session: ReturnType<typeof patientNextSession>;
  onSave: (plan: NextSession, expected: ReturnType<typeof patientNextSession>) => Promise<void>;
}) {
  const [expected] = useState(session);
  return <div className="mobile-record-form">
    <PageHeader title={name} back={back} />
    <NextSessionEditor {...props} saved={expected.plan} onSave={plan => onSave(plan, expected)} />
  </div>;
}

export default function NextSessionPrompt(props: EditorProps) {
  return <NextSessionEditor {...props} modal />;
}

function NextSessionEditor({ settings, saved, hasBooking, patientDefaultDuration, onSave, onDismiss, modal = false }: EditorProps & { modal?: boolean }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const heading = useId();
  const [purpose, setPurpose] = useState(saved?.purpose ?? '');
  const defaultMinutes = patientDefaultDuration ?? defaultNextSessionDuration;
  const [usesDefault, setUsesDefault] = useState(patientDefaultDuration !== undefined && (!saved || !!saved.usesDefault));
  const [fixedMinutes, setFixedMinutes] = useState(saved?.durationMinutes ?? defaultMinutes);
  const duration = usesDefault ? defaultMinutes : fixedMinutes;
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = sheet.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    let active = true;
    const listener = CapacitorApp.addListener('backButton', () => {
      if (!active) return;
      const picker = form.current?.querySelector<HTMLDialogElement>('dialog[open]');
      if (picker) picker.close();
      else if (!saving.current) onDismiss();
    }).catch(() => undefined);
    return () => {
      active = false;
      void listener.then(handle => handle?.remove()).catch(() => undefined);
    };
  }, [onDismiss]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || !purpose.trim()) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave({ purpose: purpose.trim(), durationMinutes: duration, ...(usesDefault && { usesDefault: true }) });
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Try again.'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const content = <>
    <header className="session-plan-heading">
      <span className="compact-row-icon"><NotePencil size={19} aria-hidden /></span>
      <h2 id={heading}>{t('Next session')}</h2>
    </header>
    <form ref={form} className="session-plan-editor" onSubmit={save}>
      {hasBooking && <p className="form-intro">{t('To change the booked time, edit the appointment separately.')}</p>}
      <Field label={t('Session purpose')}>
        <input name="purpose" value={purpose} onChange={event => setPurpose(event.target.value)} required maxLength={255}
          placeholder={t('E.g. framework try-in')} disabled={busy} />
      </Field>
      {patientDefaultDuration !== undefined && <label className="check">
        <input type="checkbox" checked={usesDefault} disabled={busy} onChange={event => {
          if (!event.target.checked) setFixedMinutes(defaultMinutes);
          setUsesDefault(event.target.checked);
        }} />
        {t('Use default duration')} · {t('{minutes} min', { minutes: defaultMinutes })}
      </label>}
      <BookingDurationPicker session settings={{ ...settings, defaultMinutes }}
        duration={duration} disabled={busy} onChange={minutes => {
          setUsesDefault(false);
          setFixedMinutes(minutes);
        }} />
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="session-plan-actions">
        <button type="button" className="text-button" disabled={busy} onClick={onDismiss}>{t(saved ? 'Cancel' : 'Skip for now')}</button>
        <button type="submit" className="button" disabled={busy || !purpose.trim()}>{busy ? t('Saving…') : t('Save')}</button>
      </div>
    </form>
  </>;

  if (!modal) return <section className="panel session-plan-form" aria-labelledby={heading}>{content}</section>;
  return <dialog ref={sheet} className="booking-sheet session-plan-form" aria-labelledby={heading} onCancel={event => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (!saving.current) onDismiss();
  }}>
    {content}
  </dialog>;
}
