import { CalendarDots, CalendarSlash, Check, ClockClockwise, ClockCounterClockwise, Swatches, X } from '@phosphor-icons/react';
import { useId, useRef } from 'react';
import { t } from '../i18n';

export const impactKey = {
  unchanged: { Icon: Check, tr: ['Turkuaz', 'Saatler korunur.'], en: ['Teal', 'Draft times stay the same.'] },
  earlier: { Icon: ClockCounterClockwise, tr: ['Mavi', 'Daha erken bir saat veya güne alınır.'], en: ['Blue', 'Moves to an earlier time or day.'] },
  'same-day': { Icon: ClockClockwise, tr: ['Kehribar', 'Aynı gün daha geçe kayar.'], en: ['Amber', 'Later on the same day.'] },
  'later-day': { Icon: CalendarDots, tr: ['Mor', 'Daha sonraki bir güne kayar.'], en: ['Violet', 'Moves to a later day.'] },
  unscheduled: { Icon: CalendarSlash, tr: ['Pembe', 'Aranan dönemde yeni saat bulunamaz.'], en: ['Rose', 'No replacement within the search period.'] },
} as const;

export default function ImpactColorKey({ turkish }: { turkish: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const label = turkish ? 'Renk anahtarı' : 'Color key';
  return <div className="patient-impact-key">
    <button type="button" ref={trigger} className="patient-key-trigger" aria-haspopup="dialog" aria-controls={id}
      onClick={() => dialog.current?.showModal()}>
      <Swatches size={16} aria-hidden />{label}
    </button>
    <dialog ref={dialog} id={id} className="patient-key-dialog" aria-labelledby={id + '-heading'}
      aria-describedby={id + '-context'} onClose={() => trigger.current?.focus({ preventScroll: true })}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="patient-key-card">
        <header>
          <h2 id={id + '-heading'}>{label}</h2>
          <button type="button" className="patient-key-close" aria-label={t('Close')} onClick={() => dialog.current?.close()}>
            <X size={18} aria-hidden />
          </button>
        </header>
        <p id={id + '-context'}>{turkish ? 'Her ok, diğer aktif hastaların taslak saatlerine en büyük etkisini gösterir.'
          : 'Each arrow shows the greatest impact on other active patients’ draft times.'}</p>
        <ul>{Object.entries(impactKey).map(([tone, entry]) => {
          const [color, meaning] = turkish ? entry.tr : entry.en;
          return <li key={tone}>
            <span className="patient-impact-swatch" data-impact={tone} aria-hidden="true"><entry.Icon size={16} weight="bold" /></span>
            <strong>{color}</strong><span>{meaning}</span>
          </li>;
        })}</ul>
      </div>
    </dialog>
  </div>;
}
