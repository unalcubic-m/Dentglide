import { SlidersHorizontal, X } from '@phosphor-icons/react';
import { useId, useRef, useState } from 'react';
import { DurationWheel } from '../components/DurationWheel';
import { formatDuration } from '../domain/availability';
import { bookingMinuteStep, maximumCustomBookingDuration, type BookingDurations } from '../domain/booking-durations';
import { maxAppointmentDuration } from '../domain/model';
import { t } from '../i18n';
import './booking-duration-picker.css';

function CustomDurationControls({ initial, heading, session, onApply, onClose }: {
  initial: number; heading: string; session: boolean; onApply: (minutes: number) => void; onClose: () => void;
}) {
  const step = session ? 1 : bookingMinuteStep;
  const maximum = session ? maxAppointmentDuration : maximumCustomBookingDuration;
  const rounded = Math.min(maximum, Math.round(initial / step) * step);
  const [hours, setHours] = useState(() => Math.floor(rounded / 60));
  const [minutes, setMinutes] = useState(() => rounded % 60);
  const total = hours * 60 + minutes;

  return <>
    <header className="booking-sheet-header">
      <h2 id={heading}>{t('Custom duration')}</h2>
      <button type="button" aria-label={t('Close')} autoFocus onClick={onClose}><X aria-hidden /></button>
    </header>
    <div className="booking-sheet-content">
      <div className="booking-duration-wheel-labels" aria-hidden="true">
        <span>{t('Hours')}</span><span>{t('Minutes')}</span>
      </div>
      <div className="booking-duration-wheels">
        <DurationWheel label={t('Hours')} maximum={Math.floor(maximum / 60)} value={hours} onChange={setHours} />
        <DurationWheel label={t('Minutes')} maximum={60 - step} step={step} value={minutes} onChange={setMinutes} />
      </div>
      {session && <output className="session-duration-total">{t('{minutes} min', { minutes: total })}</output>}
    </div>
    <footer className="booking-sheet-footer">
      <button type="button" className="button" disabled={!total} onClick={() => {
        onApply(total);
        onClose();
      }}>{t(session ? 'Use duration' : 'Find a time')}</button>
    </footer>
  </>;
}

export function BookingDurationPicker({ settings, duration, disabled, onChange, session = false }: {
  settings: BookingDurations; duration: number; disabled?: boolean; onChange: (minutes: number) => void; session?: boolean;
}) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const custom = duration > 0 && !settings.presets.includes(duration);

  return <fieldset className="booking-presets booking-duration-picker">
    <legend>{t(session ? 'Estimated duration' : 'Appointment duration')}</legend>
    <div className="booking-duration-presets">
      {settings.presets.map(minutes => <button key={minutes} type="button" className="button secondary"
        aria-pressed={minutes === duration} disabled={disabled} onClick={() => onChange(minutes)}>{formatDuration(minutes)}</button>)}
    </div>
    <div className="booking-duration-custom">
      <button type="button" className="text-button" aria-haspopup="dialog" disabled={disabled} onClick={() => {
        dialog.current?.showModal();
        setOpen(true);
      }}>
        <SlidersHorizontal size={17} aria-hidden />{t(session ? 'Custom' : 'Custom duration')}{custom && ` · ${formatDuration(duration)}`}
      </button>
    </div>
    <dialog ref={dialog} className="booking-sheet" aria-labelledby={heading} onClose={() => setOpen(false)}>
      {open && <CustomDurationControls heading={heading} session={session} initial={duration || settings.defaultMinutes}
        onApply={onChange} onClose={() => dialog.current?.close()} />}
    </dialog>
  </fieldset>;
}
