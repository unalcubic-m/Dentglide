import { CaretDoubleLeft, CaretDoubleRight, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { BalancedDraftState } from '../../src/components/useBalancedDraft';
import { formatDate } from '../../src/domain/dates';
import type { Slot } from '../../src/domain/model';
import { getLocale, t } from '../../src/i18n';
import type { BookingNavigationProps } from '../../src/screens/Appointment';
import { describeDraftImpact, draftImpactTone } from './draft-impact';
import ImpactColorKey, { impactKey } from './ImpactColorKey';
import { isCallDeclined } from './merged-model';
import { getMergedSnapshot, subscribeMerged } from './merged-store';
import { callArrowDestinations } from './patient-call-model';
import './patient-time-navigation.css';

const arrows = [
  { name: 'previousDay', label: 'Previous available day', day: true, back: true, Icon: CaretDoubleLeft },
  { name: 'previousSlot', label: 'Previous slot', day: false, back: true, Icon: CaretLeft },
  { name: 'nextSlot', label: 'Next slot', day: false, back: false, Icon: CaretRight },
  { name: 'nextDay', label: 'Next available day', day: true, back: false, Icon: CaretDoubleRight },
] as const;

export default function PatientTimeNavigation({ records, patientId, slot, duration, draft, search, from, through,
  disabled, onSelect }: BookingNavigationProps & { draft: BalancedDraftState }) {
  const { declines } = useSyncExternalStore(subscribeMerged, getMergedSnapshot);
  const remembered = useRef(new Map<string, Slot>());
  const { date, start, end } = slot;
  useLayoutEffect(() => {
    const selection = { date, start, end };
    if (date && start && end > start && !isCallDeclined(declines, patientId, selection)) {
      remembered.current.set(date, selection);
    }
  }, [date, start, end, declines, patientId]);
  const destinations = useMemo(() => disabled ? undefined : callArrowDestinations({
    records, patientId, slot, duration, plan: draft.plan, declines, remembered: remembered.current,
    search, range: { from, through },
  }), [disabled, records, patientId, slot, duration, draft.plan, declines, search, from, through]);
  const tr = getLocale() === 'tr';
  const draftReady = (records.bookingAlgorithm ?? 'balanced') !== 'balanced' || draft.status === 'ready';
  const assigned = records.patients.some(patient => patient.id === patientId && patient.status === 'Assigned');
  const time = (value: string) => tr ? value.replace(':', '.') : value;
  const dayLabel = (value: string) => formatDate(value, { day: 'numeric', month: 'short', weekday: 'short' });

  return <div className="patient-time-tools">
    <div className="patient-time-navigation" role="group" aria-label={t('Available day and slot navigation')}>
      {arrows.map(({ name, label, day, back, Icon }) => {
        const target = destinations?.[name];
        const tone = target && draftReady ? draftImpactTone(target.impact) : undefined;
        const ImpactIcon = tone && impactKey[tone].Icon;
        const mark = ImpactIcon && <ImpactIcon size={14} weight="bold" aria-hidden />;
        const destination = target && (day
          ? formatDate(target.date, { day: 'numeric', month: 'short' })
          : time(target.start));
        const range = target && `${dayLabel(target.date)}, ${time(target.start)}–${time(target.end)}`;
        let description = [t(label), range].filter(Boolean).join(', ');
        if (target && draftReady) {
          description += '. ' + describeDraftImpact(target.impact, tr);
          if (assigned && target.impact.laterDay) description += tr
            ? ' Bu saati önermek için basılı tutmak gerekir.' : ' Offering this time requires a long press.';
        } else if (target) {
          description += draft.status === 'loading'
            ? '. ' + t('Calculating the balanced draft…')
            : tr ? '. Taslak etkisi belirlenemedi.' : '. Draft impact unavailable.';
        }
        let sublabel = t(label);
        if (day && target) sublabel = `${formatDate(target.date, { weekday: 'short' })} · ${time(target.start)}`;
        if (day && !target) sublabel = tr ? 'Uygun gün' : 'Available day';
        return <button key={name} type="button" disabled={!target} data-impact={tone} aria-label={description} title={description}
          onClick={() => { if (target) onSelect({ date: target.date, start: target.start, end: target.end }); }}>
          <span className="patient-nav-destination">
            {back ? <Icon size={14} weight="bold" aria-hidden /> : mark}
            <strong>{destination ?? '—'}</strong>
            {back ? mark : <Icon size={14} weight="bold" aria-hidden />}
          </span>
          <small>{sublabel}</small>
        </button>;
      })}
      <span className="visually-hidden" role="status">{date && start && end
        ? `${dayLabel(date)}, ${time(start)}–${time(end)}` : ''}</span>
    </div>
    <ImpactColorKey turkish={tr} />
  </div>;
}
