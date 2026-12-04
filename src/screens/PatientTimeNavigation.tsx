import { CaretDoubleLeft, CaretDoubleRight, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { BalancedDraftState } from '../components/useBalancedDraft';
import { useCallForecasts } from '../components/useCallForecasts';
import { formatDate } from '../domain/dates';
import type { Slot } from '../domain/model';
import { getLocale, t } from '../i18n';
import type { BookingNavigationProps } from './Appointment';
import { describeDraftImpact, draftImpactTone } from './draft-impact';
import ImpactColorKey, { impactKey } from './ImpactColorKey';
import { isCallDeclined } from '../domain/patient-availability';
import { callArrowDestinations, type CallArrowDestinations, type CallOffer } from '../domain/call-suggestions';
import './patient-time-navigation.css';

const arrows = [
  { name: 'previousDay', label: 'Previous available day', day: true, back: true, Icon: CaretDoubleLeft },
  { name: 'previousSlot', label: 'Previous slot', day: false, back: true, Icon: CaretLeft },
  { name: 'nextSlot', label: 'Next slot', day: false, back: false, Icon: CaretRight },
  { name: 'nextDay', label: 'Next available day', day: true, back: false, Icon: CaretDoubleRight },
] as const;

export default function PatientTimeNavigation({ records, patientId, slot, duration, draft, search, from, through,
  disabled, onSelect }: BookingNavigationProps & { draft: BalancedDraftState }) {
  const declines = records.patientDeclines;
  const remembered = useRef(new Map<string, Slot>());
  const { date, start, end } = slot;
  useLayoutEffect(() => {
    const selection = { date, start, end };
    if (date && start && end > start && !isCallDeclined(declines, patientId, selection)) {
      remembered.current.set(date, selection);
    }
  }, [date, start, end, declines, patientId]);
  const destinations = useMemo(() => disabled || !draft.plan ? undefined : callArrowDestinations({
    records, patientId, slot, duration, plan: draft.plan, declines, remembered: remembered.current,
    search, range: { from, through },
  }), [disabled, records, patientId, slot, duration, draft.plan, declines, search, from, through]);
  const assigned = records.patients.some(patient => patient.id === patientId && patient.status === 'Assigned');
  const forecasts = useCallForecasts(draft, records, patientId, search, Object.values(destinations ?? {}).filter((s): s is CallOffer => !!s));
  return <>
    <PatientTimeArrows slot={slot} assigned={assigned} destinations={destinations} impactFor={forecasts.impactFor}
      draftStatus={forecasts.error ? 'error' : draft.status} onSelect={onSelect} />
    {forecasts.error && <button type="button" className="text-button" onClick={forecasts.retry}>
      {getLocale() === 'tr' ? 'Okların etkisini yeniden hesapla' : 'Retry arrow impact calculation'}</button>}
  </>;
}

export function PatientTimeArrows({ slot, assigned, destinations, draftStatus, impactFor, onSelect }: {
  slot: Slot; assigned: boolean; destinations?: CallArrowDestinations;
  impactFor?: (slot: Slot) => CallOffer['impact'] | undefined; draftStatus: BalancedDraftState['status']; onSelect: (slot: Slot) => void;
}) {
  const { date, start, end } = slot;
  const tr = getLocale() === 'tr';
  const time = (value: string) => tr ? value.replace(':', '.') : value;
  const dayLabel = (value: string) => formatDate(value, { day: 'numeric', month: 'short', weekday: 'short' });

  return <div className="patient-time-tools">
    <div className="patient-time-navigation" role="group" aria-label={t('Available day and slot navigation')}>
      {arrows.map(({ name, label, day, back, Icon }) => {
        const target = destinations?.[name];
        const impact = target && (impactFor ? impactFor(target) : draftStatus === 'ready' ? target.impact : undefined);
        const tone = impact && draftImpactTone(impact);
        const ImpactIcon = tone && impactKey[tone].Icon;
        const mark = ImpactIcon && <ImpactIcon size={14} weight="bold" aria-hidden />;
        const destination = target && (day
          ? formatDate(target.date, { day: 'numeric', month: 'short' })
          : time(target.start));
        const range = target && `${dayLabel(target.date)}, ${time(target.start)}–${time(target.end)}`;
        let description = [t(label), range].filter(Boolean).join(', ');
        if (impact) {
          description += '. ' + describeDraftImpact(impact, tr);
          if (assigned && impact.laterDay) description += tr
            ? ' Bu saati önermek için basılı tutmak gerekir.' : ' Offering this time requires a long press.';
        } else if (target) {
          description += draftStatus !== 'error'
            ? '. ' + t('Calculating the balanced draft…')
            : tr ? '. Taslak etkisi belirlenemedi.' : '. Draft impact unavailable.';
        }
        let sublabel = t(label);
        if (day && target) sublabel = `${formatDate(target.date, { weekday: 'short' })} · ${time(target.start)}`;
        if (day && !target) sublabel = tr ? 'Uygun gün' : 'Available day';
        return <button key={name} type="button" disabled={!target || (!!impactFor && !impact)} data-impact={tone} aria-label={description} title={description}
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
