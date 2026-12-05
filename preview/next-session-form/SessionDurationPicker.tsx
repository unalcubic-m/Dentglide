import { SlidersHorizontal, X } from '@phosphor-icons/react';
import { useId, useRef, useState } from 'react';
import { DurationWheel } from '../../src/components/DurationWheel';
import { formatDuration } from '../../src/domain/availability';
import { maxAppointmentDuration } from '../../src/domain/model';
import { t } from '../../src/i18n';
import '../../src/screens/appointment-booking.css';
import '../../src/screens/booking-duration-picker.css';

export default function SessionDurationPicker({ presets, duration, disabled, onChange }: {
  presets: readonly number[]; duration: number; disabled: boolean; onChange: (minutes: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [draft, setDraft] = useState<{ hours: number; minutes: number }>();
  const custom = duration > 0 && !presets.includes(duration);
  const total = draft ? draft.hours * 60 + draft.minutes : 0;

  function openPicker() {
    dialog.current?.showModal();
    setDraft({ hours: Math.floor(duration / 60), minutes: duration % 60 });
  }

  return <fieldset className="booking-presets booking-duration-picker next-session-wheel-picker" disabled={disabled}>
    <legend>Tahmini süre</legend>
    <div className="booking-duration-presets">
      {presets.map(minutes => <button key={minutes} type="button" className="button secondary"
        aria-pressed={minutes === duration} onClick={() => onChange(minutes)}>{formatDuration(minutes)}</button>)}
    </div>
    <div className="booking-duration-custom">
      <button type="button" className="text-button" aria-haspopup="dialog" onClick={openPicker}>
        <SlidersHorizontal size={17} aria-hidden />Özel{custom && ` · ${duration} dk`}
      </button>
    </div>
    <dialog ref={dialog} className="booking-sheet next-session-custom-sheet" aria-labelledby={heading} onClose={() => setDraft(undefined)}>
      <header className="booking-sheet-header">
        <h2 id={heading}>{t('Custom duration')}</h2>
        <button type="button" aria-label={t('Close')} autoFocus onClick={() => dialog.current?.close()}><X aria-hidden /></button>
      </header>
      {draft && <div className="booking-sheet-content">
        <div className="booking-duration-wheel-labels" aria-hidden="true"><span>{t('Hours')}</span><span>{t('Minutes')}</span></div>
        <div className="booking-duration-wheels">
          <DurationWheel label={t('Hours')} maximum={Math.floor(maxAppointmentDuration / 60)} value={draft.hours}
            onChange={hours => setDraft(current => current && current.hours !== hours ? { ...current, hours } : current)} />
          <DurationWheel label={t('Minutes')} maximum={59} value={draft.minutes}
            onChange={minutes => setDraft(current => current && current.minutes !== minutes ? { ...current, minutes } : current)} />
        </div>
      </div>}
      <footer className="booking-sheet-footer next-session-custom-footer">
        <p>Toplam <strong>{total} dk</strong></p>
        <button type="button" className="button" disabled={!total || total > maxAppointmentDuration} onClick={() => {
          onChange(total);
          dialog.current?.close();
        }}>Süreyi seç</button>
      </footer>
    </dialog>
  </fieldset>;
}
