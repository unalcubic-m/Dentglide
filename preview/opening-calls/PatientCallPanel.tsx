import { CalendarBlank, CheckCircle, Info, WarningCircle } from '@phosphor-icons/react';
import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { BalancedDraftState } from '../../src/components/useBalancedDraft';
import { daysBetween, formatDate, minutes } from '../../src/domain/dates';
import type { Slot } from '../../src/domain/model';
import { getLocale } from '../../src/i18n';
import type { BookingTimePanelProps } from '../../src/screens/Appointment';
import { describeDraftImpact } from './draft-impact';
import { HoldButton } from './HoldButton';
import { declineMerged, getMergedSnapshot, subscribeMerged, undoMerged } from './merged-store';
import { isCallDeclined } from './merged-model';
import { callOfferImpact, nextCallOffer } from './patient-call-model';
import './patient-call.css';

type PatientCallPanelProps = BookingTimePanelProps & { draft: BalancedDraftState };

function sameSlot(a: Slot, b: Slot) {
  return a.date === b.date && a.start === b.start && a.end === b.end;
}

export default function PatientCallPanel({ records, patientId, slot, duration, draft, search, onSelect, onBlockedChange }: PatientCallPanelProps) {
  const snapshot = useSyncExternalStore(subscribeMerged, getMergedSnapshot);
  const { declines, undo } = snapshot;
  const tr = getLocale() === 'tr';
  const patient = records.patients.find(row => row.id === patientId);
  const valid = !!patient && patient.status !== 'Passive' && !!slot.date && !!slot.start && slot.end > slot.start && duration > 0;
  const refused = valid && isCallDeclined(declines, patientId, slot);
  const dayRefused = refused && declines.some(row => row.patientId === patientId && row.date === slot.date && !row.start);
  const [approval, setApproval] = useState<{ slot: Slot; laterDay: number; snapshot: typeof snapshot }>();
  const [lastAnswer, setLastAnswer] = useState<{ slot: Slot; decline: typeof undo }>();
  const [error, setError] = useState('');
  const { date, start, end } = slot;
  const alternative = useMemo(() => refused
    ? nextCallOffer(records, declines, patientId, date, duration, draft.plan, search) : undefined,
  [refused, records, declines, patientId, date, duration, draft.plan, search]);
  const impact = useMemo(() => {
    if (refused) return alternative?.impact;
    if (valid) return callOfferImpact(records, declines, patientId, { date, start, end }, draft.plan, search);
  }, [refused, alternative, valid, records, declines, patientId, date, start, end, draft.plan, search]);
  const offer = refused ? alternative : slot;
  const riskApproved = offer && approval?.snapshot === snapshot && sameSlot(approval.slot, offer) && approval.laterDay >= (impact?.laterDay ?? 0);
  const needsHold = patient?.status === 'Assigned' && !!impact?.laterDay && !riskApproved;
  const blocked = refused || needsHold;
  useLayoutEffect(() => {
    onBlockedChange(blocked);
    return () => onBlockedChange(false);
  }, [blocked, onBlockedChange]);

  if (!valid) return null;
  const undoable = undo?.kind === 'decline' && undo.decline.patientId === patientId;
  const dateText = (value: string) => formatDate(value, { day: 'numeric', month: 'short', weekday: 'short' });
  const timeText = (value: string) => tr ? value.replace(':', '.') : value;
  const offerAction = offer && (tr ? `${timeText(offer.start)} saatini öner` : `Offer ${offer.start}`);
  const delayDays = offer ? daysBetween(date, offer.date) : 0;
  const dayAction = refused && delayDays > 0
    ? (tr ? `${dateText(date)} uygun değil` : `Unavailable on ${dateText(date)}`)
    : (tr ? 'O gün uygun değil' : 'Unavailable that day');
  const ImpactIcon = impact?.laterDay ? WarningCircle : impact?.delayed ? Info : CheckCircle;

  function answer(wholeDay: boolean) {
    const declined = wholeDay ? { patientId, date } : { patientId, date, start, end };
    try {
      onSelect({ date, start, end });
      declineMerged(declined);
      setLastAnswer({ slot: { date, start, end }, decline: getMergedSnapshot().undo });
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : (tr ? 'Yanıt kaydedilemedi.' : 'Could not save the response.'));
    }
  }

  function undoAnswer() {
    try {
      undoMerged();
      if (lastAnswer && lastAnswer.decline === undo && minutes(lastAnswer.slot.end) - minutes(lastAnswer.slot.start) === duration) {
        onSelect(lastAnswer.slot);
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : (tr ? 'Yanıt geri alınamadı.' : 'Could not undo the response.'));
    }
  }

  function useOffer() {
    if (!offer) return;
    const selection = { date: offer.date, start: offer.start, end: offer.end };
    if (needsHold && impact) setApproval({ slot: selection, laterDay: impact.laterDay, snapshot });
    onSelect(selection);
    setError('');
  }

  return <section className="patient-call" aria-label={tr ? 'Hasta müsaitliği' : 'Patient availability'}>
    {undoable && <div className="patient-call-feedback"><small role="status">{snapshot.feedback}</small>
      <button className="text-button" type="button" onClick={undoAnswer}>{tr ? 'Geri al' : 'Undo'}</button></div>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {refused && <div className="patient-call-offer" aria-live="polite">
      <CalendarBlank size={18} aria-hidden /><div>{offer
        ? <><small>{delayDays > 0
          ? (tr ? `Sonraki uygun gün · ${delayDays} gün sonra` : `Next available day · ${delayDays} day${delayDays === 1 ? '' : 's'} later`)
          : (tr ? 'Aynı gün alternatif saat' : 'Another time on the same day')}</small>
          <strong>{dateText(offer.date)} · {timeText(offer.start)}–{timeText(offer.end)}</strong></>
        : <strong>{tr ? 'Aranan tarihlerde uygun saat bulunamadı.' : 'No suitable time in the search period.'}</strong>}
      </div></div>}
    {impact && (refused || impact.delayed > 0) && <p className="patient-call-impact" data-warn={impact.laterDay > 0}>
      <ImpactIcon size={18} aria-hidden /> <span>{describeDraftImpact(impact, tr)}</span></p>}
    {(refused || needsHold) && offerAction && offer && (needsHold
      ? <HoldButton fullWidth key={offer.date + offer.start} label={offerAction} onConfirm={useOffer} />
      : <button type="button" className="button secondary patient-call-select" onClick={useOffer}>{offerAction}</button>)}
    {!dayRefused && <div className="patient-call-responses">
      {!refused && <button type="button" className="button secondary" onClick={() => answer(false)}>
        {tr ? 'Bu saat uygun değil' : 'Unavailable at this time'}</button>}
      <button type="button" className="button secondary" onClick={() => answer(true)}>
        {dayAction}</button>
    </div>}
  </section>;
}
