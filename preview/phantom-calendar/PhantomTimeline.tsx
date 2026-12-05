import { CaretDown, CaretLeft, CaretRight, PencilSimple } from '@phosphor-icons/react';
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { breaksForDate, hoursForDate } from '../../src/domain/availability';
import { addDays, minutes } from '../../src/domain/dates';
import type { Records, Slot } from '../../src/domain/model';
import { CalendarTimeline, type CalendarEntry } from '../../src/screens/CalendarViews';
import type { buildPlan, PlanEntry } from './plan';
import '../../src/screens/calendar.css';

export const demandHoldLabel = 'Taslakta ayrılan süre';
const detailDate = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
const calendarTones = { saved: 'visit', first: 'inactive', draft: 'inactive', demand: 'busy', closed: 'blocked' } as const;
type TimelineKind = keyof typeof calendarTones;
type TimelineEntry = CalendarEntry & { slot: Slot; statusLabel: string; draft?: PlanEntry };

function dayLink(date: string, entry?: string) {
  const query = new URLSearchParams({ date });
  if (entry) query.set('entry', entry);
  return '#/calendar?' + query.toString();
}

function timelineEntry(id: string, title: string, statusLabel: string, slot: Slot, kind: TimelineKind, draft?: PlanEntry): TimelineEntry {
  const shortTitle = kind === 'closed' ? 'Kapalı' : title.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join('');
  return { id, title, shortTitle, statusLabel, slot, draft, tone: calendarTones[kind],
    start: minutes(slot.start), end: minutes(slot.end), href: dayLink(slot.date, id), warnings: [statusLabel] };
}

function TimelineDetail({ entry, close, onEdit }: { entry: TimelineEntry; close: () => void; onEdit: (entry: PlanEntry) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal(); }, []);
  const date = detailDate.format(new Date(entry.slot.date + 'T12:00:00'));
  return <dialog className="phantom-dialog phantom-timeline-detail" ref={dialog} onClose={close} aria-labelledby="phantom-timeline-detail-title">
    <h2 id="phantom-timeline-detail-title">{entry.title}</h2>
    <p>{date} · {entry.slot.start}–{entry.slot.end}</p>
    <p className="muted">{entry.statusLabel}</p>
    {entry.draft?.purpose && <p>{entry.draft.purpose}</p>}
    <div className="phantom-timeline-detail-actions">
      {entry.draft && <button type="button" className="button secondary" onClick={() => { close(); onEdit(entry.draft!); }}>
        <PencilSimple size={17} aria-hidden />Süreyi düzenle
      </button>}
      <button type="button" className="button" onClick={() => dialog.current?.close()}>Kapat</button>
    </div>
  </dialog>;
}

export function PhantomTimeline({ plan, records, date, today, onDate, onEdit }: {
  plan: ReturnType<typeof buildPlan>; records: Records; date: string; today: string;
  onDate: (date: string) => void; onEdit: (entry: PlanEntry) => void;
}) {
  const [view, setView] = useState<'day' | 'three'>('day');
  const [detailId, setDetailId] = useState<string>();
  const steps = view === 'three' ? 3 : 1;
  const lastDate = [date, plan.fillThrough, plan.dates.at(-1) ?? today].sort().at(-1)!;
  const days = Array.from({ length: steps }, (_, offset) => addDays(date, offset)).filter(day => day <= lastDate).map(day => {
    const entries: TimelineEntry[] = [];
    for (const item of plan.appointments) {
      if (item.date !== day) continue;
      const title = (item.patientId ? plan.patientNames.get(item.patientId) : undefined) || item.title || 'Kapalı';
      entries.push(timelineEntry('saved-' + item.id, title, item.kind === 'Block' ? 'Kapalı' : 'Kayıtlı randevu', item,
        item.kind === 'Block' ? 'closed' : 'saved'));
    }
    for (const draft of plan.entries) {
      if (draft.suggestion?.date !== day) continue;
      const kind = draft.protectsCapacity ? 'demand' : draft.patient.status === 'Assigned' ? 'first' : 'draft';
      const label = kind === 'demand' ? demandHoldLabel : kind === 'first' ? 'İlk randevu · taslak' : 'Seans önerisi · taslak';
      entries.push(timelineEntry(kind + '-' + draft.patient.id, draft.patient.name, label, draft.suggestion, kind, draft));
    }
    for (const entry of breaksForDate(records, day)) {
      entries.push(timelineEntry('break-' + entry.rule.id + entry.source, entry.rule.title, 'Mola', entry, 'closed'));
    }
    for (const off of records.timeOff) {
      if (off.from <= day && off.through >= day && off.hours) {
        entries.push(timelineEntry('off-' + off.id + day, off.title, 'Kapalı', { date: day, ...off.hours }, 'closed'));
      }
    }
    return { date: day, entries, busy: false };
  });
  const entries = days.flatMap(day => day.entries);
  const hours = days.flatMap(day => hoursForDate(records, day.date));
  const start = Math.floor(Math.min(8 * 60, ...hours.map(window => minutes(window.start)), ...entries.map(entry => entry.start)) / 60) * 60;
  const end = Math.ceil(Math.max(17 * 60, ...hours.map(window => minutes(window.end)), ...entries.map(entry => entry.end)) / 60) * 60;
  const detail = entries.find(entry => entry.id === detailId);
  const closedToday = records.timeOff.find(off => !off.hours && off.from <= date && off.through >= date);

  function selectDate(day: string) {
    if (!day || day < today || day > lastDate) return;
    setDetailId(undefined);
    onDate(day);
  }

  function pickTimelineLink(event: MouseEvent<HTMLElement>) {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href^="#/calendar?"]');
    if (!link) return;
    event.preventDefault();
    const params = new URLSearchParams(link.hash.split('?')[1]);
    const entry = params.get('entry');
    if (entry) setDetailId(entry);
    else selectDate(params.get('date') ?? date);
  }

  return <section className="phantom-timeline" aria-label="Taslak randevu takvimi" onClick={pickTimelineLink}>
    <div className="panel calendar-card">
      <div className="calendar-toolbar phantom-timeline-toolbar">
        <label className="calendar-layout-control">
          <select value={view} aria-label="Takvim görünümü" onChange={event => {
            setDetailId(undefined);
            setView(event.target.value === 'three' ? 'three' : 'day');
          }}>
            <option value="day">Günlük</option><option value="three">3 gün</option>
          </select>
          <CaretDown size={14} aria-hidden />
        </label>
        <button type="button" className="text-button" onClick={() => selectDate(today)}>Bugün</button>
      </div>
      <div className="phantom-timeline-navigation">
        <button type="button" className="icon-button" aria-label="Önceki günler" disabled={date <= today}
          onClick={() => selectDate([today, addDays(date, -steps)].sort()[1])}><CaretLeft size={18} aria-hidden /></button>
        <input type="date" aria-label="Takvim tarihi" min={today} max={lastDate} value={date} onChange={event => selectDate(event.target.value)} />
        <button type="button" className="icon-button" aria-label="Sonraki günler" disabled={days.at(-1)?.date === lastDate}
          onClick={() => selectDate(addDays(date, steps))}><CaretRight size={18} aria-hidden /></button>
      </div>
      <div className="phantom-timeline-legend" aria-label="Takvim işaretleri">
        <span data-tone="saved">Kayıtlı</span><span data-tone="first">İlk randevu</span>
        <span data-tone="draft">Taslak seans</span><span data-tone="demand">Ayrılan süre</span>
      </div>
      {view === 'day' && (closedToday || !hours.length) && <p className="phantom-timeline-note">{closedToday?.title || 'Çalışma saati yok'}</p>}
      <CalendarTimeline days={days} selected={date} start={start} end={end} compact={view === 'three'} daily={view === 'day'}
        dayHref={dayLink} onSelect={() => {}} />
    </div>
    {detail && <TimelineDetail key={detail.id} entry={detail} close={() => setDetailId(undefined)} onEdit={onEdit} />}
  </section>;
}
