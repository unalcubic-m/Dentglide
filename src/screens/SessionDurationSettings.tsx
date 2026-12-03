import { Plus, X } from '@phosphor-icons/react';
import { useState } from 'react';
import { Field, PageHeader, RecordForm } from '../components/ui';
import { formatDuration } from '../domain/availability';
import { defaultClosureMinutes, getBookingDurations, isCustomBookingDuration } from '../domain/booking-durations';
import { maxAppointmentDuration, type RecordChange, type Records } from '../domain/model';
import { getLocale, t, type Message } from '../i18n';
import './booking-duration-picker.css';
import './session-duration-settings.css';

function DurationField({ label, value, onChange, disabled }: {
  label: string; value: string; onChange: (value: string) => void; disabled?: boolean;
}) {
  return <label className="field session-duration-field">
    <span>{label}</span>
    <span className="session-duration-input">
      <input type="number" inputMode="numeric" aria-label={label} min={1} max={maxAppointmentDuration} step={1}
        required disabled={disabled} value={value} onChange={event => onChange(event.target.value)} />
      <span aria-hidden>{getLocale() === 'tr' ? 'dk' : 'min'}</span>
    </span>
  </label>;
}

export default function DurationSettings({ records, save }: {
  records: Records; save: (change: RecordChange) => Promise<void>;
}) {
  const tr = getLocale() === 'tr';
  const defaults = getBookingDurations(records);
  const [general, setGeneral] = useState(String(defaults.defaultMinutes));
  const [first, setFirst] = useState<string | null>(() => defaults.firstVisitMinutes === undefined
    ? null : String(defaults.firstVisitMinutes));
  const [closure, setClosure] = useState(String(defaults.closureMinutes ?? defaultClosureMinutes));
  const [presets, setPresets] = useState(defaults.presets);
  const [newMinutes, setNewMinutes] = useState('');
  const [presetError, setPresetError] = useState<Message>();
  const [saved, setSaved] = useState(false);

  function addPreset() {
    const minutes = Number(newMinutes);
    if (!isCustomBookingDuration(minutes)) {
      setPresetError('Enter a duration from 5 to 1,435 minutes in 5-minute increments.');
      return;
    }
    if (presets.includes(minutes)) {
      setPresetError('This duration is already on the list.');
      return;
    }
    setPresets([...presets, minutes].sort((left, right) => left - right));
    setPresetError(undefined);
    setNewMinutes('');
    setSaved(false);
  }

  return <>
    <PageHeader title={t('Appointment durations')} back="/data" />
    <RecordForm submit={t('Save durations')} onSave={async () => {
      await save(current => ({ ...current, bookingDurations: {
        ...current.bookingDurations, independentPresets: true, presets, defaultMinutes: Number(general),
        firstVisitMinutes: first === null ? undefined : Number(first), closureMinutes: Number(closure),
      } }));
      setSaved(true);
    }}>
      <div className="session-duration-defaults" onChange={() => setSaved(false)}>
        <DurationField label={tr ? 'Genel seans süresi' : 'General session duration'} value={general} onChange={setGeneral} />
        <p className="muted">{tr ? 'Hastanın kayıtlı seans süresi varsa o süre kullanılır.' : 'A saved patient estimate takes priority.'}</p>
        <DurationField label={tr ? 'İlk randevu süresi' : 'First-visit duration'} value={first ?? general}
          disabled={first === null} onChange={setFirst} />
        <p className="muted">{tr ? 'Önceki klinik ziyareti olmayan Atanan hastalar için.' : 'For assigned patients with no previous clinical visit.'}</p>
        <label className="check">
          <input type="checkbox" checked={first === null} onChange={event => setFirst(event.target.checked ? null : general)} />
          {tr ? 'Genel süreyi kullan' : 'Use general duration'}
        </label>
      </div>
      <details className="session-duration-details">
        <summary>{tr ? 'Hızlı süreler' : 'Quick durations'}</summary>
        <ul className="session-duration-presets">
          {presets.map(minutes => <li className="duration-settings-option" key={minutes}>
            <span>{formatDuration(minutes)}</span>
            <button type="button" className="icon-button" disabled={presets.length === 1}
              aria-label={t('Remove {duration}', { duration: formatDuration(minutes) })} onClick={() => {
                setPresets(presets.filter(value => value !== minutes));
                setPresetError(undefined);
                setSaved(false);
              }}><X size={17} aria-hidden /></button>
          </li>)}
        </ul>
        <div className="duration-settings-add">
          <Field label={t('New duration (min)')}>
            <input type="text" inputMode="numeric" value={newMinutes} onChange={event => {
              setNewMinutes(event.target.value);
              setPresetError(undefined);
            }} onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addPreset();
              }
            }} />
          </Field>
          <button type="button" className="button secondary" onClick={addPreset}><Plus size={16} aria-hidden />{t('Add')}</button>
        </div>
        {presetError && <p className="form-error" role="alert">{t(presetError)}</p>}
      </details>
      <details className="session-duration-details" onChange={() => setSaved(false)}>
        <summary>{tr ? 'Kapalı zaman' : 'Calendar closure'}</summary>
        <DurationField label={tr ? 'Kapalı zaman süresi' : 'Calendar closure duration'} value={closure} onChange={setClosure} />
      </details>
      {saved && <p className="save-status" role="status">{t('Appointment durations saved.')}</p>}
    </RecordForm>
  </>;
}
