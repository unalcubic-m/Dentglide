import { ArrowLeft, ArrowRight, CalendarBlank, CheckCircle, Clock, Info, WarningCircle } from '@phosphor-icons/react';
import { useMemo, useRef, useState } from 'react';
import { CalendarAccessMessage, type DeviceCalendarAccess } from '../components/DeviceCalendarAccess';
import { HoldButton } from '../components/HoldButton';
import type { BalancedDraftState } from '../components/useBalancedDraft';
import { useCallForecasts } from '../components/useCallForecasts';
import { ButtonLink, newId, path, PatientStatusPill } from '../components/ui';
import { formatDuration } from '../domain/availability';
import { calendarEventsWithBuffer, eventBufferFor } from '../domain/calendar-event-buffer';
import { callSlotsOnDate, type CallOffer } from '../domain/call-suggestions';
import { addDays, formatDate, minutes, titleDate } from '../domain/dates';
import type { RecordChange, Records, Slot, Visit } from '../domain/model';
import { nextSessionEstimate } from '../domain/next-sessions';
import { availablePatients } from '../domain/opening-patients';
import { recordPatientDecline, sameDecline, undoPatientDecline } from '../domain/patient-availability';
import { deleteAppointment, freeAppointmentWindows, isSlotAvailable, saveAppointment, slotOrder, suggestionLookaheadDays } from '../domain/workflows';
import { errorMessage, getLocale, t } from '../i18n';
import { BookingPhoneButton } from './Appointment';
import { useAppointmentCalendar, verifyImpactCalendar } from './AppointmentCalendarCheck';
import { DraftStatus } from './BalancedDraft';
import { bestForecastOffer, describeDraftImpact, formatDecline } from './draft-impact';
import { declinesByPatient, fitsOpening } from './opening-call-windows';
import './opening-call.css';

type Props = {
  records: Records; slot: Slot; now: Date; back: string; draft: BalancedDraftState; calendarAccess: DeviceCalendarAccess;
  save: (change: RecordChange) => Promise<void>; refresh: () => Promise<void>;
};
type Conversation = { selected?: Slot; refused?: Slot; approved?: {
  impact: CallOffer['impact']; records: Records; plan: BalancedDraftState['plan']; revision: number;
} };
type Booking = { visit: Visit; patientName: string; promoted: boolean };

const sameSlot = (a: Slot, b?: Slot) => a.date === b?.date && a.start === b.start && a.end === b.end;
const inWindow = (w: Slot, s: Slot) => w.date === s.date && w.start <= s.start && w.end >= s.end;
const exact = ({ date, start, end }: Slot): Slot => ({ date, start, end });
const time = (value: string) => getLocale() === 'tr' ? value.replace(':', '.') : value;
const range = (s: Slot) => `${time(s.start)}–${time(s.end)}`;
function openingRoute(s: Slot, back: string, manual = false) {
  const query = new URLSearchParams({ ...exact(s), from: back.startsWith('/calendar') ? 'calendar' : 'today', opening: '1' });
  if (manual) query.set('manual', '1');
  return '/appointments/new?' + query;
}

function undoBooking(records: Records, { visit, promoted }: Booking) {
  const current = records.appointments.find(a => a.id === visit.id);
  if (!current || current.kind !== 'Visit' || !sameSlot(current, visit) || current.patientId !== visit.patientId ||
    current.title !== visit.title || current.status !== 'Scheduled' || current.notes || current.procedure || current.nextSession ||
    current.exceptions.length || current.ignoredCalendarEventIds?.length || current.ignoredScheduleOverlapKeys?.length ||
    records.notes.some(note => note.appointmentId === visit.id)) throw new Error('This appointment changed. Open it again and try again.');
  const next = deleteAppointment(records, visit.id);
  if (promoted && !next.appointments.some(row => row.kind === 'Visit' && row.patientId === visit.patientId &&
    (row.status === 'Scheduled' || row.status === 'Completed'))) {
    next.patients = next.patients.map(row => row.id === visit.patientId && row.status === 'Active' ? { ...row, status: 'Assigned' } : row);
  }
  next.tasks = next.tasks.map(row => row.bookingCallback?.bookedVisit === visit.id ? {
    ...row, completedOn: null, bookingCallback: { dismissedReturns: row.bookingCallback.dismissedReturns },
  } : row);
  return next;
}

export default function OpeningCall({ records, slot, back, now, calendarAccess, draft, save, refresh }: Props) {
  const tr = getLocale() === 'tr';
  const [view, setView] = useState({ trail: [] as string[], index: 0, calls: {} as Record<string, Conversation> });
  const [lastBooking, setLastBooking] = useState<Booking>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const buffer = eventBufferFor(records);
  const bufferMinutes = buffer.enabled ? buffer.minutes : 0;
  const availableThrough = addDays(slot.date, suggestionLookaheadDays);
  const calendar = useAppointmentCalendar(calendarAccess, true, slot, slot.date, availableThrough, bufferMinutes);
  const rawEvents = calendar.range.state === 'ready' ? calendar.range.events : undefined;
  const search = useMemo(() => ({ now, availableThrough, events: calendarEventsWithBuffer(rawEvents, bufferMinutes) }),
    [now, availableThrough, rawEvents, bufferMinutes]);
  const ready = calendar.range.state !== 'loading' && calendar.range.state !== 'error' && draft.status === 'ready' && !!draft.plan;
  const free = useMemo(() => freeAppointmentWindows(records, slot.date, search)
    .filter(w => w.start < slot.end && w.end > slot.start)
    .map(w => ({ date: w.date, start: w.start > slot.start ? w.start : slot.start, end: w.end < slot.end ? w.end : slot.end })),
  [records, slot, search]);
  const split = free.length > 0 && (free.length !== 1 || !sameSlot(free[0], slot));
  const byPatient = useMemo(() => declinesByPatient(records.patientDeclines), [records.patientDeclines]);
  const roster = useMemo(() => availablePatients(records, now), [records, now]);
  const fitting = useMemo(() => roster.filter(c => free.some(w => fitsOpening(w, c.minutes, byPatient.get(c.patient.id) ?? []))),
    [roster, free, byPatient]);
  const candidates = roster.filter(c => fitting.includes(c) || (view.calls[c.patient.id]?.refused &&
    !byPatient.get(c.patient.id)?.some(d => d.date === slot.date && !d.start)));
  const savedId = view.trail[view.index];
  const candidate = candidates.find(c => c.patient.id === savedId) ?? fitting[0] ?? candidates[0];
  const patient = candidate?.patient;
  const id = patient?.id ?? '';
  const call = view.calls[id] ?? {};
  const options = useMemo(() => ready && candidate && free.length ? callSlotsOnDate(records, records.patientDeclines,
    id, slot.date, candidate.minutes, search, slot) : [], [ready, candidate, free, records, id, slot, search]);
  const within = useMemo(() => options.filter(o => inWindow(slot, o)), [options, slot]);
  // Only consider times outside the opening after all of this patient's in-window options are exhausted.
  const candidatesForTime = within.length ? within : options;
  const selected = candidatesForTime.find(o => sameSlot(o, call.selected));
  const projected = draft.plan?.entries.find(e => e.patient.id === id)?.suggestion;
  const forecastSlots = useMemo(() => {
    const priority = candidatesForTime.find(o => sameSlot(o, projected));
    return priority ? [priority, ...candidatesForTime.filter(o => o !== priority)] : candidatesForTime;
  }, [projected, candidatesForTime]);
  const queue = draft.forecasts?.records === records ? draft.forecasts : undefined;
  const best = selected ? undefined : bestForecastOffer(forecastSlots, o => queue?.get(id, o)?.result);
  const forecasts = useCallForecasts(draft, records, id, search, selected ? [selected] : best ? [best] : forecastSlots);
  const offer = selected ?? best ?? forecastSlots[0];
  const impact = selected ? forecasts.impactFor(selected) : best?.impact;
  const reviewed = call.refused && byPatient.get(id)?.some(d => sameDecline(d, { patientId: id, ...call.refused! }));
  const guarded = impact && patient?.status === 'Assigned' && impact.laterDay > 0 && !(selected && call.approved &&
    call.approved.records === records && call.approved.plan === draft.plan && call.approved.revision === calendarAccess.revision &&
    JSON.stringify(call.approved.impact) === JSON.stringify(impact));
  const mustOffer = !!guarded || !!reviewed || (!!call.selected && !selected);
  const reviewedOffer = useRef({ source: draft.forecasts, revision: calendarAccess.revision, id, offer, impact, mustOffer });
  reviewedOffer.current = { source: draft.forecasts, revision: calendarAccess.revision, id, offer, impact, mustOffer };
  const trail = savedId === id || !patient ? view.trail : [...view.trail.slice(0, view.index + 1), id];
  const index = trail === view.trail ? view.index : trail.length - 1;
  function neighbour(step: number) {
    for (let i = index + step; i >= 0 && i < trail.length; i += step) {
      if (trail[i] !== id && candidates.some(c => c.patient.id === trail[i])) return { id: trail[i], index: i };
    }
  }
  const fresh = fitting.find(c => !trail.includes(c.patient.id));
  const previous = neighbour(-1);
  const next = neighbour(1) ?? (fresh && { id: fresh.patient.id, index: undefined });
  function browse(to: string, at?: number) {
    if (busy || id === to) return;
    const visited = at === undefined ? [...trail.slice(0, index + 1), to] : trail;
    setView({ ...view, trail: visited, index: at ?? visited.length - 1 });
    setError('');
  }
  function remember(change: Conversation) {
    setView({ trail, index, calls: { ...view.calls, [id]: change } });
  }
  async function act(action: () => Promise<void>) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch (cause) { setError(errorMessage(cause, 'Could not save. Try again.')); }
    finally { writing.current = false; setBusy(false); }
  }
  function decline(day: boolean) {
    if (!patient || (!day && (!offer || !impact))) return;
    const response = day ? { patientId: id, date: slot.date } : { patientId: id, ...exact(offer!) };
    void act(async () => {
      await save(current => recordPatientDecline(current, response));
      setLastBooking(undefined);
      remember(day ? {} : { refused: exact(offer!) });
    });
  }
  function choose() {
    if (!offer || !impact || busy) return;
    remember({ selected: exact(offer), approved: guarded
      ? { impact, records, plan: draft.plan, revision: calendarAccess.revision } : undefined });
  }
  function book() {
    if (!offer || !impact || !patient || !ready || mustOffer) return;
    void act(async () => {
      if (patient.status === 'Assigned') {
        await verifyImpactCalendar(calendarAccess, slot.date, availableThrough, bufferMinutes, calendar.range);
      }
      try { await calendar.verify(offer, [], false, true, []); }
      catch (cause) { calendarAccess.refresh(); throw cause; }
      const estimate = nextSessionEstimate(records, patient, true);
      const visit: Visit = { ...exact(offer), id: newId(), patientId: id, kind: 'Visit', status: 'Scheduled',
        title: (estimate.purpose || patient.nextAction.trim() || t('Appointment')).slice(0, 255), notes: '', procedure: '', exceptions: [] };
      try {
        await save(current => {
          const checked = new Date();
          const latest = reviewedOffer.current;
          if (latest.source !== draft.forecasts || latest.revision !== calendarAccess.revision || latest.id !== id ||
              latest.impact !== impact || latest.mustOffer || !sameSlot(visit, latest.offer) ||
              JSON.stringify(current) !== JSON.stringify(records) || !isSlotAvailable(current, visit, { ...search, now: checked })) {
            throw new Error('This time is no longer suggested. Choose another time.');
          }
          return saveAppointment(current, visit, {}, checked);
        });
      } catch (cause) { await refresh(); throw cause; }
      setLastBooking({ visit, patientName: patient.name, promoted: patient.status === 'Assigned' });
      setNotice(tr ? `${patient.name} · ${range(visit)} randevusu kaydedildi.` : `Appointment saved for ${patient.name} · ${range(visit)}.`);
    });
  }
  const latest = records.patientDeclines.at(-1);
  const lastDecline = latest?.date === slot.date ? latest : undefined;
  const feedback = notice || (!lastBooking && lastDecline && formatDecline(lastDecline,
    records.patients.find(row => row.id === lastDecline.patientId)?.name ?? ''));
  function undo() {
    void act(async () => {
      if (lastBooking) await save(current => undoBooking(current, lastBooking));
      else if (lastDecline) {
        await save(current => undoPatientDecline(current, lastDecline));
        const restored = lastDecline.start && lastDecline.end ? { date: lastDecline.date, start: lastDecline.start, end: lastDecline.end } : undefined;
        const updated = [...trail, lastDecline.patientId];
        setView({ trail: updated, index: updated.length - 1, calls: { ...view.calls, [lastDecline.patientId]: { selected: restored } } });
      }
      setLastBooking(undefined); setNotice(tr ? 'İşlem geri alındı.' : 'Action undone.');
    });
  }
  const pending = (byPatient.get(id) ?? []).filter(row => row.date === slot.date && row.start && row.end);
  const heading = tr ? 'Hasta önerileri' : 'Suggested patients';
  const actionLabel = offer && (tr ? `${time(offer.start)} saatini öner` : `Offer ${time(offer.start)}`);
  const ImpactIcon = impact?.laterDay ? WarningCircle : impact?.delayed ? Info : CheckCircle;
  return <div className="opening-call">
    <a className="back" href={path(back)}><ArrowLeft aria-hidden />{back.startsWith('/calendar')
      ? (tr ? 'Takvime dön' : 'Back to calendar') : (tr ? 'Randevu boşluklarına dön' : 'Back to appointment openings')}</a>
    <header><p className="eyebrow">{titleDate(slot.date)}</p><h1>{tr ? 'Boşluk doldurma' : 'Fill opening'}</h1></header>
    <div className="opening-call-window"><Clock size={24} aria-hidden /><div>
      <small>{tr ? 'Seçilen zaman aralığı' : 'Selected opening'}</small><strong>{range(slot)}</strong></div>
      <span>{formatDuration(minutes(slot.end) - minutes(slot.start))}</span></div>
    {feedback && <div className="opening-call-feedback"><span role="status">{feedback}</span>
      {(lastBooking || (!notice && lastDecline)) && <button type="button" className="text-button" disabled={busy} onClick={undo}>{tr ? 'Geri al' : 'Undo'}</button>}</div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <CalendarAccessMessage access={calendarAccess} result={calendar.range} />
    <DraftStatus draft={draft} />
    {ready && split && <section className="panel opening-call-card"><h2>{tr ? 'Kalan boşluklar' : 'Remaining openings'}</h2>
      {free.map(w => <a className="small-row" key={w.start} href={path(openingRoute(w, back))}><strong>{range(w)}</strong><ArrowRight aria-hidden /></a>)}</section>}
    {ready && <section className="panel opening-call-card" aria-label={heading}>
      <header><h2>{heading}</h2>{free.length > 0 && candidates.length > 1 && <label className="opening-patient-menu">
        <span aria-hidden>{tr ? 'Listeden seç ▾' : 'Pick from list ▾'}</span>
        <select aria-label={tr ? 'Listeden hasta seç' : 'Choose a patient from the list'} value={id} disabled={busy} onChange={e => browse(e.target.value)}>
          {candidates.map(c => <option key={c.patient.id} value={c.patient.id}>{c.patient.name} · {t(c.patient.status)}</option>)}
        </select></label>}</header>
      {!free.length ? <p>{tr ? 'Bu zaman aralığı artık uygun değil.' : 'This opening is no longer available.'}</p>
        : !candidate || !patient ? <p>{tr ? 'Bu boşluk için önerilebilecek hasta kalmadı.' : 'No eligible patients remain for this opening.'}</p> : <>
        <div className="opening-call-person"><span aria-hidden className="opening-call-avatar">{patient.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('')}</span>
          <div><h3>{patient.name}</h3><small>{[patient.nextAction, formatDuration(candidate.minutes)].filter(Boolean).join(' · ')}</small></div>
          <PatientStatusPill status={patient.status} /></div>
        {patient.phone.trim() && <BookingPhoneButton phone={patient.phone.trim()} />}
        {patient.summary.trim() && <details><summary>{t('About the patient')}</summary><p className="preserve">{patient.summary}</p></details>}
        <div className="opening-call-nav" role="group" aria-label={heading}>
          {[previous, next].map((dest, n) => { const Icon = n ? ArrowRight : ArrowLeft;
            return <button key={n} type="button" disabled={busy || !dest} onClick={() => dest && browse(dest.id, dest.index)}>
              <Icon size={16} aria-hidden /><span>{n ? (tr ? 'Sonraki hasta' : 'Next patient') : (tr ? 'Önceki hasta' : 'Previous patient')}
                {dest && <small>{candidates.find(c => c.patient.id === dest.id)?.patient.name}</small>}</span></button>; })}
        </div>
        {!!pending.length && <small>{tr ? 'Uygun olmayan saatler' : 'Unavailable times'} · {pending.map(d => `${time(d.start!)}–${time(d.end!)}`).join(', ')}</small>}
        {offer ? <>{(selected || best) && <div className="opening-call-time"><small>{reviewed ? (tr ? 'Aynı gün alternatif saat' : 'Another time on the same day')
          : (tr ? 'Hastaya teklif edilecek saat' : 'Time to offer')}</small><strong>{range(offer)}</strong></div>}
          {!inWindow(slot, offer) && <small>{tr ? 'Bu saat seçilen aralığın dışında. İlk boşluk başka bir hasta için açık kalır.'
            : 'This time is outside the selected opening. The original opening stays available for another patient.'}</small>}
          {candidatesForTime.length > 1 && <label className="opening-call-time">{tr ? 'Saat seç' : 'Choose time'}
            <select value={impact || selected ? offer.start : ''} disabled={busy} onChange={e => {
              const picked = candidatesForTime.find(o => o.start === e.target.value);
              if (picked) remember({ selected: exact(picked), refused: call.refused });
            }}>{!impact && !selected && <option value="" disabled>{tr ? 'Saat seç' : 'Choose time'}</option>}
              {candidatesForTime.map(o => <option key={o.start} value={o.start}>{range(o)}</option>)}</select></label>}
          <div className="opening-call-impact" role="status" data-warning={!!impact?.laterDay}>
            {impact && <ImpactIcon size={18} aria-hidden />}<div><strong>{tr ? 'Taslak takvime etkisi' : 'Impact on draft calendar'}</strong>
              {impact ? <p>{describeDraftImpact(impact, tr)}</p> : forecasts.error ? <><p>{tr ? 'Etki hesaplanamadı.' : 'Could not check the draft impact.'}</p>
                <button type="button" className="text-button" onClick={forecasts.retry}>{t('Retry')}</button></>
                : <p>{tr ? 'Taslak takvim hesaplanıyor…' : 'Checking the draft calendar…'}</p>}</div></div>
          <div className="opening-call-actions">
            {mustOffer && actionLabel ? guarded ? <HoldButton key={id + offer.start + JSON.stringify(impact)} fullWidth label={actionLabel} onConfirm={choose} />
              : <button type="button" className="button" onClick={choose} disabled={busy || !impact}>{actionLabel}</button>
              : <button type="button" className="button" onClick={book} disabled={busy || !impact}>{tr ? 'Randevuyu kaydet' : 'Save appointment'}</button>}
            <button type="button" className="button secondary" disabled={busy || !impact} onClick={() => decline(false)}>{tr ? 'Bu saat uygun değil' : 'Unavailable at this time'}</button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => decline(true)}>{tr ? 'O gün uygun değil' : 'Unavailable that day'}</button>
          </div></> : <><p>{tr ? 'Aynı gün başka uygun saat kalmadı.' : 'No more eligible times on this day.'}</p>
            <button type="button" className="button secondary" onClick={() => decline(true)} disabled={busy}>{tr ? 'O gün uygun değil' : 'Unavailable that day'}</button></>}
      </>}
    </section>}
    {ready && draft.plan && <details className="panel opening-call-draft" onToggle={e => setDraftOpen(e.currentTarget.open)}><summary>{tr ? 'Taslak takvim' : 'Draft calendar'}</summary>
      {draftOpen && draft.plan.entries.filter(entry => entry.suggestion).sort((a,b) => slotOrder(a.suggestion!, b.suggestion!)).map(entry => <div key={entry.patient.id} className="small-row">
        <span>{entry.patient.name}</span><small>{formatDate(entry.suggestion!.date)} · {range(entry.suggestion!)}</small></div>)}</details>}
    <ButtonLink to={openingRoute(slot, back, true)} secondary>{tr ? 'Randevu formunu aç' : 'Open appointment form'}</ButtonLink>
    <ButtonLink to={'/calendar?date=' + slot.date} secondary icon={CalendarBlank}>{tr ? 'Takvimde gör' : 'View in calendar'}</ButtonLink>
  </div>;
}
