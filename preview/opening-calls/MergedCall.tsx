import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarBlank, CheckCircle, Clock, Info, WarningCircle } from '@phosphor-icons/react';
import { minutes, titleDate } from '../../src/domain/dates';
import type { Records, Slot } from '../../src/domain/model';
import { HoldButton } from './HoldButton';
import {
  containsSlot, dayCandidates, dayWindows, patientOffers, previewDraft, windowCandidates,
  type Decline, type Offer,
} from './merged-model';
import './mockup.css';
import './merged-call.css';

export type MergedCallProps = {
  slot: Slot;
  back: string;
  records: Records;
  declines: Decline[];
  message?: string;
  onBook: (patientId: string, slot: Slot) => void;
  onDecline: (decline: Decline) => void;
  onUndo?: () => void;
};

type Conversation = { selected?: Slot; refused?: Slot; approvedLaterDay?: number };
type Browsing = { trail: string[]; index: number; calls: Record<string, Conversation> };
type Destination = { id: string; index?: number };

function restore(key: string): Browsing {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Browsing | null;
    if (saved && Array.isArray(saved.trail) && Number.isInteger(saved.index) && saved.calls) return saved;
  } catch { /* The call still works if browser storage is unavailable. */ }
  return { trail: [], index: 0, calls: {} };
}

function clock(time: string) { return time.replace(':', '.'); }
function range(slot: Slot) { return `${clock(slot.start)}–${clock(slot.end)}`; }
function same(a: Slot, b?: Slot) { return a.date === b?.date && a.start === b.start && a.end === b.end; }
function exact({ date, start, end }: Slot): Slot { return { date, start, end }; }
function windowLink(window: Slot, back: string) {
  const query = new URLSearchParams({ ...exact(window) });
  if (back.startsWith('/calendar')) {
    query.set('from', 'calendar');
    query.set('opening', '1');
    return '#/appointments/new?' + query;
  }
  return '#/today/opening?' + query;
}
function statusLabel(status: string) { return status === 'Assigned' ? 'Atanan' : 'Aktif'; }

function Impact({ offer }: { offer: Offer }) {
  const { laterDay, delayed } = offer.impact;
  const Icon = laterDay ? WarningCircle : delayed ? Info : CheckCircle;
  return <div className="call-impact" data-tone={laterDay ? 'warning' : delayed ? 'neutral' : 'good'}>
    <Icon size={18} aria-hidden />
    <div><strong>Taslak takvime etkisi</strong>
      <p>{laterDay ? `${laterDay} aktif hastanın taslak randevusu daha sonraki bir güne kayar.`
        : delayed ? `${delayed} aktif hastanın taslak saati aynı gün içinde değişir.`
        : 'Diğer aktif hastaların taslak saatleri gecikmez.'}</p>
    </div>
  </div>;
}

export default function MergedCall({ slot, back, records, declines, onBook, onDecline, onUndo, message }: MergedCallProps) {
  const key = `dentglide-merged-calls-view-v1-${slot.date}-${slot.start}-${slot.end}`;
  const [view, setView] = useState(() => restore(key));
  const [error, setError] = useState('');
  const [draftOpen, setDraftOpen] = useState(false);
  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify(view)); } catch { /* Only used to resume a call. */ }
  }, [key, view]);

  const free = useMemo(() => dayWindows(records, slot.date).filter(w => w.start < slot.end && w.end > slot.start)
    .map(w => ({ ...w, start: w.start > slot.start ? w.start : slot.start, end: w.end < slot.end ? w.end : slot.end })),
  [records, slot.date, slot.start, slot.end]);
  const hasRemainder = free.length > 0 && (free.length !== 1 || !same(free[0], slot));
  const fitting = useMemo(() => windowCandidates(records, declines, slot), [records, declines, slot]);
  const roster = useMemo(() => dayCandidates(records, declines, slot.date), [records, declines, slot.date]);
  // A patient who just declined the only fitting time may still discuss a later opening on this call.
  const candidates = roster.filter(({ patient }) => fitting.some(c => c.patient.id === patient.id)
    || (view.trail.includes(patient.id) && declines.some(row => row.patientId === patient.id && row.date === slot.date && row.start)));
  const savedId = view.trail[view.index];
  const candidate = candidates.find(c => c.patient.id === savedId) ?? fitting[0] ?? candidates[0];
  const patient = candidate?.patient;
  const id = patient?.id ?? '';
  const call = view.calls[id] ?? {};
  const options = useMemo(() => id && free.length ? patientOffers(records, declines, id, slot) : [], [records, declines, id, slot, free]);
  const reviewed = call.refused && declines.some(d => d.patientId === id && d.date === call.refused?.date
    && d.start === call.refused?.start && d.end === call.refused?.end);
  const chosen = options.find(option => same(option, call.selected));
  const restoredRefusal = !reviewed && call.refused ? options.find(option => same(option, call.refused)) : undefined;
  const offer = chosen ?? restoredRefusal ?? options[0];
  const guarded = offer && patient?.status === 'Assigned' && offer.impact.laterDay > (chosen ? call.approvedLaterDay ?? 0 : 0);
  const mustOffer = reviewed || guarded || (!!call.selected && !chosen);
  const draft = useMemo(() => draftOpen ? previewDraft(records, declines) : [], [draftOpen, records, declines]);

  // Keep navigation distinct from clinical actions, including when a completed call advances the queue.
  const trail = savedId === id || !patient ? view.trail : [...view.trail.slice(0, view.index + 1), id];
  const index = trail === view.trail ? view.index : trail.length - 1;
  function neighbour(step: number): Destination | undefined {
    for (let i = index + step; i >= 0 && i < trail.length; i += step) {
      if (trail[i] !== id && candidates.some(c => c.patient.id === trail[i])) return { id: trail[i], index: i };
    }
  }
  const fresh = fitting.find(c => !trail.includes(c.patient.id));
  const next = neighbour(1) ?? (fresh && { id: fresh.patient.id });
  function browse(to: Destination) {
    if (to.id === id) return;
    const path = to.index === undefined ? [...trail.slice(0, index + 1), to.id] : trail;
    setError('');
    setView({ ...view, trail: path, index: to.index ?? path.length - 1 });
  }
  function remember(update: Conversation) {
    setView({ trail, index, calls: { ...view.calls, [id]: update } });
  }
  function attempt(action: () => void) {
    try { setError(''); action(); }
    catch (err) { setError(err instanceof Error ? err.message : 'İşlem kaydedilemedi.'); }
  }
  function decline(wholeDay: boolean) {
    if (!patient || (!wholeDay && !offer)) return;
    attempt(() => {
      onDecline(wholeDay ? { patientId: id, date: slot.date } : { patientId: id, ...exact(offer!) });
      if (!wholeDay && offer) remember({ refused: exact(offer) });
    });
  }

  const within = options.filter(option => containsSlot(slot, option)).sort((a, b) => a.start.localeCompare(b.start));
  const backLabel = back.startsWith('/calendar') ? 'Takvime dön' : 'Randevu boşluklarına dön';
  const duration = minutes(slot.end) - minutes(slot.start);
  const durationLabel = duration % 60 === 0 ? `${duration / 60} sa` : `${duration} dk`;
  const patientDeclines = declines.filter(row => row.date === slot.date && row.patientId === id && row.start && row.end);
  return <div className="call-embedded"><div className="call-main">
    <a className="merged-back" href={'#' + back}><ArrowLeft size={18} aria-hidden />{backLabel}</a>
    <div className="call-intro"><p><CalendarBlank size={16} aria-hidden />{titleDate(slot.date)}</p><h1>Boşluk doldurma</h1></div>
    <div className="call-opening"><Clock size={26} aria-hidden /><div><small>Seçilen zaman aralığı</small>
      <strong>{range(slot)}</strong></div><span>{durationLabel}</span></div>
    {message && <div className="call-feedback"><p role="status">{message}</p>
      {onUndo && <button type="button" onClick={() => attempt(onUndo)}>Geri al</button>}</div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {hasRemainder && <section className="panel merged-remainders"><h2>Kalan boşluklar</h2>
      {free.map(window => <a className="small-row" key={window.start} href={windowLink(window, back)}>
        <strong>{range(window)}</strong><ArrowRight size={16} aria-hidden /></a>)}</section>}

    <section className="call-card" aria-label="Hasta önerileri">
      <header className="call-card-head"><h2>Hasta önerileri</h2>
        {free.length > 0 && candidates.length > 1 && <label className="call-choice"><span>Listeden seç ▾</span>
          <select aria-label="Listeden hasta seç" value={id} onChange={e => browse({ id: e.target.value })}>
            {candidates.map(c => <option key={c.patient.id} value={c.patient.id}>{c.patient.name} · {statusLabel(c.patient.status)}</option>)}
          </select></label>}</header>
      {!free.length ? <p>Bu zaman aralığı artık dolu.</p> : !patient ? <p>Bu boşluk için önerilebilecek hasta kalmadı.</p> : <>
        <div className="call-person"><span className="call-avatar" aria-hidden>{patient.name.split(' ').slice(0, 2).map(s => s[0]).join('')}</span>
          <div><h3 aria-live="polite" aria-atomic="true">{patient.name}</h3><p>{[patient.nextAction, `${candidate.minutes} dk`].filter(Boolean).join(' · ')}</p></div>
          <span className="call-status" data-kind={statusLabel(patient.status)}>{statusLabel(patient.status)}</span></div>
        <div className="call-patient-nav" role="group" aria-label="Bu boşluk için hasta seçimi">
          {[neighbour(-1), next].map((dest, n) => {
            const label = n === 0 ? 'Önceki hasta' : 'Sonraki hasta';
            const Icon = n === 0 ? ArrowLeft : ArrowRight;
            const name = candidates.find(c => c.patient.id === dest?.id)?.patient.name;
            return <button type="button" key={label} aria-label={label} disabled={!dest} aria-describedby={dest ? 'merged-to-' + n : undefined}
              onClick={() => dest && browse(dest)}><Icon size={17} aria-hidden /><span>{label}
                {dest && <small id={'merged-to-' + n}>{name}</small>}</span></button>;
          })}
        </div>
        {!!patientDeclines.length && <small>Uygun olmayan saatler: {patientDeclines.map(d => `${clock(d.start!)}–${clock(d.end!)}`).join(', ')}</small>}
        {offer ? <>
          <div className="call-offer"><small>{reviewed ? 'Aynı gün alternatif saat' : 'Hastaya teklif edilecek saat'}</small><strong>{range(offer)}</strong></div>
          {!containsSlot(slot, offer) && <small>Bu saat seçilen aralığın dışında. İlk boşluk başka bir hasta için açık kalır.</small>}
          {within.length > 1 && <label className="merged-time">Saat seç
            <select aria-label="Teklif saati seç" value={within.some(o => o.start === offer.start) ? offer.start : ''}
              onChange={e => { const o = within.find(item => item.start === e.target.value); if (o) remember({ selected: exact(o), refused: call.refused }); }}>
              {!containsSlot(slot, offer) && <option value="" disabled>{range(offer)}</option>}
              {within.map(o => <option key={o.start} value={o.start}>{range(o)}</option>)}
            </select></label>}
          <Impact offer={offer} />
          <div className="call-actions">
            {mustOffer ? guarded
              ? <HoldButton key={id + offer.start} fullWidth label={`${clock(offer.start)} saatini öner`}
                onConfirm={() => remember({ selected: exact(offer), approvedLaterDay: offer.impact.laterDay })} />
              : <button className="call-primary" onClick={() => remember({ selected: exact(offer) })}>{clock(offer.start)} saatini öner</button>
              : <button className="call-primary" onClick={() => attempt(() => onBook(id, exact(offer)))}>Randevuyu kaydet</button>}
            {!reviewed && <button className="call-secondary" onClick={() => decline(false)}>Bu saat uygun değil</button>}
            <button className="call-secondary" onClick={() => decline(true)}>O gün uygun değil</button>
          </div>
        </> : <><p>Aynı gün başka uygun saat kalmadı.</p><button className="call-secondary" onClick={() => decline(true)}>O gün uygun değil</button></>}
      </>}
    </section>
    <details className="call-tools" onToggle={event => setDraftOpen(event.currentTarget.open)}><summary>Taslak takvim</summary>
      {draft.map(entry => <div className="call-row" key={entry.patientId}><span>{records.patients.find(p => p.id === entry.patientId)?.name}</span>
        <small>{titleDate(entry.date)} · {range(entry)}</small></div>)}</details>
    <a className="button secondary" href={'#/calendar?date=' + slot.date}><CalendarBlank size={18} aria-hidden />Takvimde gör</a>
  </div></div>;
}
