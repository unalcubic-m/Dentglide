import { CalendarBlank, CheckCircle, Info, WarningCircle } from '@phosphor-icons/react';
import { useLayoutEffect, useMemo, useState } from 'react';
import type { BalancedDraftState } from '../components/useBalancedDraft';
import { useCallForecasts } from '../components/useCallForecasts';
import { daysBetween, formatDate, minutes } from '../domain/dates';
import type { Slot } from '../domain/model';
import { errorMessage, getLocale, t } from '../i18n';
import type { AppointmentFormProps, BookingTimePanelProps } from './Appointment';
import { DraftStatus } from './BalancedDraft';
import { bestForecastOffer, describeDraftImpact, formatDecline } from './draft-impact';
import { HoldButton } from '../components/HoldButton';
import { isCallDeclined, recordPatientDecline, sameDecline, undoPatientDecline, type PatientDecline } from '../domain/patient-availability';
import { callSlotsOnDate, nextCallOffer, type CallOffer } from '../domain/call-suggestions';
import './patient-call.css';

type PatientCallPanelProps = BookingTimePanelProps & { draft: BalancedDraftState; save: AppointmentFormProps['save'] };

function sameSlot(a: Slot, b: Slot) {
  return a.date === b.date && a.start === b.start && a.end === b.end;
}

export default function PatientCallPanel({ records, patientId, slot, duration, draft, search, disabled, through, fixedOpening = false, save, onSelect, onBlockedChange }: PatientCallPanelProps) {
  const declines = records.patientDeclines;
  const undo = declines.filter(row => row.patientId === patientId).at(-1);
  const [saving, setSaving] = useState(false);
  const tr = getLocale() === 'tr';
  const patient = records.patients.find(row => row.id === patientId);
  const valid = !!patient && patient.status !== 'Passive' && !!slot.date && !!slot.start && slot.end > slot.start && duration > 0;
  const refused = valid && isCallDeclined(declines, patientId, slot);
  const dayRefused = refused && declines.some(row => row.patientId === patientId && row.date === slot.date && !row.start);
  const [approval, setApproval] = useState<{ slot: Slot; impact: CallOffer['impact']; records: typeof records; plan: BalancedDraftState['plan'] }>();
  const [lastAnswer, setLastAnswer] = useState<{ slot: Slot; decline: PatientDecline }>();
  const [error, setError] = useState('');
  const { date, start, end } = slot;
  const choices = useMemo(() => {
    if (disabled || !valid || !draft.plan) return [];
    if (!refused) return [{ date, start, end }];
    if (fixedOpening) return [];
    const preferred = nextCallOffer(records, declines, patientId, date, duration, draft.plan, search, through);
    if (!preferred) return [];
    const rest = callSlotsOnDate(records, declines, patientId, preferred.date, duration, search);
    return [preferred, ...rest.filter(other => !sameSlot(other, preferred))];
  }, [disabled, valid, draft.plan, refused, date, start, end, fixedOpening, records, declines, patientId, duration, search, through]);
  // The quick planner determines the search day and first candidate. Only a full
  // booking forecast can establish the best alternative to offer during the call.
  const source = draft.forecasts?.records === records ? draft.forecasts : undefined;
  const best = bestForecastOffer(choices, choice => source?.get(patientId, choice)?.result);
  const forecasts = useCallForecasts(draft, records, patientId, search, best ? [best] : choices);
  const offer = refused ? best : valid ? slot : undefined;
  const impact = !disabled && offer ? forecasts.impactFor(offer) : undefined;
  const riskApproved = offer && approval?.records === records && approval.plan === draft.plan
    && sameSlot(approval.slot, offer) && JSON.stringify(approval.impact) === JSON.stringify(impact);
  const needsHold = patient?.status === 'Assigned' && !!impact?.laterDay && !riskApproved;
  const waitingForImpact = valid && patient.status === 'Assigned' && !impact;
  const blocked = saving || refused || needsHold || waitingForImpact;
  useLayoutEffect(() => {
    onBlockedChange(blocked);
    return () => onBlockedChange(false);
  }, [blocked, onBlockedChange]);

  const undoable = undo?.patientId === patientId && !!patient && patient.status !== 'Passive';
  if (!valid && !undoable) return null;
  const dateText = (value: string) => formatDate(value, { day: 'numeric', month: 'short', weekday: 'short' });
  const timeText = (value: string) => tr ? value.replace(':', '.') : value;
  const offerAction = offer && (tr ? `${timeText(offer.start)} saatini öner` : `Offer ${offer.start}`);
  const delayDays = offer ? daysBetween(date, offer.date) : 0;
  const dayAction = refused && delayDays > 0
    ? (tr ? `${dateText(date)} uygun değil` : `Unavailable on ${dateText(date)}`)
    : (tr ? 'O gün uygun değil' : 'Unavailable that day');
  const ImpactIcon = impact?.laterDay ? WarningCircle : impact?.delayed ? Info : CheckCircle;

  async function answer(wholeDay: boolean) {
    if (saving) return;
    const declined = wholeDay ? { patientId, date } : { patientId, date, start, end };
    try {
      setSaving(true);
      onSelect({ date, start, end });
      await save(current => recordPatientDecline(current, declined));
      setLastAnswer({ slot: { date, start, end }, decline: declined });
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not save. Try again.'));
    } finally { setSaving(false); }
  }

  async function undoAnswer() {
    if (!undo || saving) return;
    try {
      setSaving(true);
      await save(current => undoPatientDecline(current, undo));
      if (lastAnswer && sameDecline(lastAnswer.decline, undo) && minutes(lastAnswer.slot.end) - minutes(lastAnswer.slot.start) === duration) {
        onSelect(lastAnswer.slot);
      }
      setError('');
    } catch (err) {
      setError(errorMessage(err, 'Could not save. Try again.'));
    } finally { setSaving(false); }
  }

  function useOffer() {
    if (!offer) return;
    const selection = { date: offer.date, start: offer.start, end: offer.end };
    if (needsHold && impact) setApproval({ slot: selection, impact, records, plan: draft.plan });
    if (!sameSlot(selection, slot)) onSelect(selection);
    setError('');
  }

  return <section className="patient-call" aria-label={tr ? 'Hasta müsaitliği' : 'Patient availability'}>
    {undoable && <div className="patient-call-feedback"><small role="status">{formatDecline(undo, patient.name)}</small>
      <button className="text-button" type="button" disabled={saving} onClick={() => void undoAnswer()}>{tr ? 'Geri al' : 'Undo'}</button></div>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {valid && !draft.plan && <DraftStatus draft={draft} />}
    {valid && draft.plan && choices.length > 0 && !impact && !disabled && (forecasts.error
      ? <button type="button" className="text-button" onClick={forecasts.retry}>{tr ? 'Taslak etkisini yeniden hesapla' : 'Retry draft impact calculation'}</button>
      : <small role="status">{t('Calculating the balanced draft…')}</small>)}
    {refused && !fixedOpening && draft.plan && !disabled && (offer || !choices.length) && <div className="patient-call-offer" aria-live="polite">
      <CalendarBlank size={18} aria-hidden /><div>{offer
        ? <><small>{delayDays > 0
          ? (tr ? `Sonraki uygun gün · ${delayDays} gün sonra` : `Next available day · ${delayDays} day${delayDays === 1 ? '' : 's'} later`)
          : (tr ? 'Aynı gün alternatif saat' : 'Another time on the same day')}</small>
          <strong>{dateText(offer.date)} · {timeText(offer.start)}–{timeText(offer.end)}</strong></>
        : <strong>{tr ? 'Aranan tarihlerde uygun saat bulunamadı.' : 'No suitable time in the search period.'}</strong>}
      </div></div>}
    {impact && (refused || impact.delayed > 0 || impact.earlierSameDay > 0 || !!impact.earlierDate) && <p className="patient-call-impact" data-warn={impact.laterDay > 0}>
      <ImpactIcon size={18} aria-hidden /> <span>{describeDraftImpact(impact, tr)}</span></p>}
    {(refused || needsHold) && !!impact && offerAction && offer && (needsHold
      ? <HoldButton fullWidth key={offer.date + offer.start} label={offerAction} onConfirm={useOffer} />
      : <button type="button" className="button secondary patient-call-select" onClick={useOffer}>{offerAction}</button>)}
    {valid && !fixedOpening && !dayRefused && <div className="patient-call-responses">
      {!refused && <button type="button" disabled={saving} className="button secondary" onClick={() => void answer(false)}>
        {tr ? 'Bu saat uygun değil' : 'Unavailable at this time'}</button>}
      <button type="button" disabled={saving} className="button secondary" onClick={() => void answer(true)}>
        {dayAction}</button>
    </div>}
  </section>;
}
