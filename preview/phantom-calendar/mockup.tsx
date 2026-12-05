import { ArrowsLeftRight, CalendarBlank, CaretRight, Clock, Flask, ListChecks, PencilSimple, Phone, ShieldCheck, UsersThree } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Brand } from '../../src/App';
import { Empty, Field, PatientAssignmentDate, Pill, RecordForm, value } from '../../src/components/ui';
import { clockTime, localDate } from '../../src/domain/dates';
import { maxAppointmentDuration, type Records, type Slot } from '../../src/domain/model';
import { DateReview, RankingStatus } from './DateReview';
import { PhantomTimeline, demandHoldLabel } from './PhantomTimeline';
import { PlanComparison, type ComparisonMode, type PlanVersion } from './PlanComparison';
import { optimizePlan } from './optimize-plan';
import type { OrderSearchInput, OrderSearchUpdate } from './search-orders';
import { bootSnapshotKey, loadPreview } from './snapshot';
import { buildPlan, groupOrder, usesFillWindow, type Estimate, type Estimates, type Group, type PlanEntry } from './plan';
import { readReviewedDates, storeReviewedDates, type DateReviewKind } from './review-dates';
import '../../src/theme.css';
import './mockup.css';

const locale = 'tr-TR';
const shortDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
const historyDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
const atDate = (date: string) => new Date(date + 'T12:00:00');
const slotLabel = (slot: Slot) => `${shortDate.format(atDate(slot.date))} · ${slot.start}–${slot.end}`;
const estimatesKey = 'dentglide-phantom-estimates-v1';
const groupHeadings = {
  ready: { label: 'Aktif · Randevuya hazır', icon: CalendarBlank },
  lab: { label: 'Aktif · Laboratuvar bekleyen', icon: Flask },
  task: { label: 'Aktif · Engelleyici görevi olan', icon: ListChecks },
  other: { label: 'Aktif · Diğer beklemeler', icon: Clock },
  assigned: { label: 'Atanan · Randevuya hazır', icon: UsersThree },
  'assigned-blocked': { label: 'Atanan · Takip bekleyen', icon: Clock },
  reply: { label: 'Hasta yanıtı bekleyen', icon: Phone },
};
const holdLabels = { lab: 'Laboratuvar', task: 'Görev', other: 'Takip', reply: 'Hasta yanıtı' };
const previewRoutes = { patients: '#/patients', calendar: '#/calendar', compare: '#/compare', treatment: '#/dates/treatment', assignment: '#/dates/assignment' };
type PreviewTab = keyof typeof previewRoutes;

function previewTab(): PreviewTab {
  return (Object.keys(previewRoutes) as PreviewTab[]).find(tab => previewRoutes[tab] === location.hash) ?? 'patients';
}

function readEstimates(): Estimates {
  try { return JSON.parse(sessionStorage.getItem(estimatesKey) ?? '{}'); }
  catch { return {}; }
}

function estimateMessage(entry: PlanEntry) {
  if (usesFillWindow(entry.group)) return '14 gün içinde uygun boşluk yok';
  return 'Kaydedilen çalışma saatlerinde uygun boşluk yok';
}

function PatientRankingDate({ entry }: { entry: PlanEntry }) {
  const { patient, lastAppointmentOn } = entry;
  if (lastAppointmentOn) return <small>Son tamamlanan randevu · <time dateTime={lastAppointmentOn}>{historyDate.format(atDate(lastAppointmentOn))}</time></small>;
  if (patient.assignedOn) return <small><PatientAssignmentDate assignedOn={patient.assignedOn} /></small>;
  return <small>Kayıt tarihi · <time dateTime={patient.createdOn}>{historyDate.format(atDate(patient.createdOn))}</time></small>;
}

function durationLabel(entry: PlanEntry) {
  return `${entry.duration} dk${entry.usesDefaultDuration ? ' · varsayılan süre' : ''}`;
}

function DemandGroup({ id, entries, readyLab, onDate, onEdit }: {
  id: Group; entries: PlanEntry[]; readyLab: Set<string>;
  onDate: (date: string) => void; onEdit: (entry: PlanEntry) => void;
}) {
  const { label, icon: Icon } = groupHeadings[id];
  return <section className="phantom-group" aria-labelledby={`phantom-${id}`}>
    <div className="phantom-section-heading">
      <h2 id={`phantom-${id}`}><Icon size={19} aria-hidden />{label}</h2>
      <Pill>{entries.length}</Pill>
    </div>
    {entries.length ? <ul className="panel compact-list phantom-rows">
      {entries.map(entry => <li className="phantom-row" key={entry.patient.id}>
        <div className="phantom-row-top">
          <div>
            <strong>{entry.patient.name}</strong>
            <PatientRankingDate entry={entry} />
            {entry.purpose && <small>{entry.purpose}</small>}
            {!entry.purpose && readyLab.has(entry.patient.id) && <small>Laboratuvar işi geldi</small>}
          </div>
          {entry.group !== 'reply' && <button type="button" className="icon-button" aria-label={`${entry.patient.name} için tahmini düzenle`} onClick={() => onEdit(entry)}>
            <PencilSimple size={17} aria-hidden />
          </button>}
        </div>
        {entry.holds.length > 0 && <ul className="phantom-holds">
          {entry.holds.map((hold, index) => <li key={index}>
            <span>{holdLabels[hold.type]}</span> · {hold.title}{hold.waitingDays !== undefined && ` · ${Math.max(0, hold.waitingDays)} gündür bekliyor`}
          </li>)}
        </ul>}
        {entry.group === 'reply' ? <div className="phantom-unplaced"><small>Yanıt için daha sonra aranabilir</small></div> : entry.suggestion
          ? <button type="button" className="phantom-slot-link" data-demand={entry.protectsCapacity} onClick={() => onDate(entry.suggestion!.date)}>
            <CalendarBlank size={17} aria-hidden />
            <span><strong><time dateTime={entry.suggestion.date}>{slotLabel(entry.suggestion)}</time></strong>
              <small>{durationLabel(entry)}{entry.protectsCapacity && ` · ${demandHoldLabel}`}</small>
            </span>
            <CaretRight size={16} aria-hidden />
          </button>
          : <div className="phantom-unplaced">
            <small>{estimateMessage(entry)} · {durationLabel(entry)}</small>
          </div>}
      </li>)}
    </ul> : <div className="panel"><Empty>Bu grupta planlanacak hasta yok.</Empty></div>}
  </section>;
}

function EstimateEditor({ entry, estimate, onSave, onClose }: {
  entry: PlanEntry; estimate?: Estimate; onSave: (estimate: Estimate) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  return <dialog className="phantom-dialog" ref={dialog} aria-labelledby="phantom-editor-title" onClose={onClose}>
    <h2 id="phantom-editor-title">Seans süresi</h2>
    <p className="muted">{entry.patient.name}</p>
    <RecordForm submit="Süreyi uygula" cancel={onClose} onSave={async data => {
      const duration = value(data, 'duration');
      onSave({ minutes: duration ? Number(duration) : undefined });
    }}>
      <Field label="Seans süresi (dk)"><input name="duration" type="number" min={1} max={maxAppointmentDuration} step={1}
        defaultValue={estimate?.minutes} placeholder={String(entry.duration)} /></Field>
    </RecordForm>
  </dialog>;
}

function PhantomCalendar({ records, revision }: { records: Records; revision?: number }) {
  const [tab, setTab] = useState(previewTab);
  const lastPlanView = useRef<'patients' | 'calendar' | 'compare'>('patients');
  const [version, setVersion] = useState<PlanVersion>('mean');
  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>('mean');
  const [orderSearch, setOrderSearch] = useState<{ input: OrderSearchInput; update: OrderSearchUpdate }>();
  const [selected, setSelected] = useState('');
  const [estimates, setEstimates] = useState(readEstimates);
  const [reviewedDates, setReviewedDates] = useState(readReviewedDates);
  const [editing, setEditing] = useState<PlanEntry>();
  const [now, setNow] = useState(() => new Date());
  const baseline = useMemo(() => buildPlan(records, estimates, now, reviewedDates), [records, estimates, now, reviewedDates]);
  const needsOptimization = tab === 'compare' || version !== 'current' || orderSearch !== undefined;
  const optimized = useMemo(() => needsOptimization ? optimizePlan(records, estimates, now, reviewedDates, baseline) : undefined,
    [needsOptimization, records, estimates, now, reviewedDates, baseline]);
  const searchInput = useMemo(() => optimized ? {
    records, estimates, reviewedDates, now, baseline, standard: optimized.standard.plan, trial: optimized.trial?.plan,
  } : undefined, [records, estimates, reviewedDates, now, baseline, optimized]);
  const searchUpdate = orderSearch?.input === searchInput ? orderSearch?.update : undefined;
  const comparison = searchUpdate && 'threeDays' in searchUpdate ? searchUpdate : undefined;
  const plan = version === 'threeDays' ? comparison?.threeDays ?? baseline
    : version === 'sevenDays' ? comparison?.sevenDays ?? baseline : version === 'mean' ? comparison?.meanPlan ?? baseline : baseline;
  const reviewKind = tab === 'treatment' || tab === 'assignment' ? tab : undefined;
  const firstSuggested = plan.entries.flatMap(entry => entry.suggestion ? [entry.suggestion.date] : []).sort()[0];
  const today = localDate(now);
  const date = selected >= today ? selected : firstSuggested || plan.dates[0] || today;

  useEffect(() => {
    if (!searchInput) return;
    const worker = new Worker(new URL('./search-orders.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<OrderSearchUpdate>) => {
      setOrderSearch({ input: searchInput, update: data });
      if (!('checked' in data)) worker.terminate();
    };
    worker.onerror = () => {
      setOrderSearch({ input: searchInput, update: { error: 'failed' } });
      worker.terminate();
    };
    worker.postMessage(searchInput);
    return () => worker.terminate();
  }, [searchInput]);

  useEffect(() => {
    const follow = () => setTab(previewTab());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);
  useEffect(() => {
    function refreshTime() {
      const next = new Date();
      setNow(previous => {
        const day = localDate(next);
        if (day !== localDate(previous)) return next;
        const previousTime = clockTime(previous.getHours() * 60 + previous.getMinutes());
        const nextTime = clockTime(next.getHours() * 60 + next.getMinutes());
        const changedVisit = records.appointments.some(visit => visit.kind === 'Visit' && visit.status === 'Scheduled'
          && visit.date === day && (visit.end <= previousTime) !== (visit.end <= nextTime));
        return changedVisit ? next : previous;
      });
    }
    const tomorrow = new Date(now);
    tomorrow.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(refreshTime, tomorrow.getTime() - now.getTime());
    window.addEventListener('focus', refreshTime);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refreshTime);
    };
  }, [now, records]);
  function showTab(next: PreviewTab) {
    if (tab === 'patients' || tab === 'calendar' || tab === 'compare') lastPlanView.current = tab;
    setTab(next);
    location.hash = previewRoutes[next];
    window.scrollTo(0, 0);
  }
  function showDate(day: string) {
    setSelected(day);
    showTab('calendar');
  }
  function showCalendar(nextVersion: PlanVersion, day?: string) {
    setVersion(nextVersion);
    setSelected(day ?? '');
    showTab('calendar');
  }
  function saveReviewedDate(kind: DateReviewKind, patientId: string, value?: string) {
    const entries = { ...reviewedDates[kind], [patientId]: value };
    if (!value) delete entries[patientId];
    const next = { ...reviewedDates, [kind]: entries };
    storeReviewedDates(next);
    setReviewedDates(next);
  }
  return <div className="phantom-app" data-revision={revision}>
    <header className="mobile-header"><Brand /><span className="device-status"><ShieldCheck aria-hidden />Telefon kayıtları</span></header>
    <main className="phantom-main">
      {reviewKind ? <DateReview key={reviewKind} kind={reviewKind}
        patients={reviewKind === 'treatment' ? plan.rankingPatients : records.patients.filter(patient => patient.status === 'Assigned')}
        treatments={records.treatments} dates={reviewedDates} today={localDate(now)}
        onNavigate={showTab} onBack={() => showTab(lastPlanView.current)}
        onSave={(patientId, value) => saveReviewedDate(reviewKind, patientId, value)} /> : <>
      <header className="phantom-title">
        <span className="phantom-title-icon"><CalendarBlank size={23} aria-hidden /></span>
        <div>
          <h1>Taslak takvim</h1>
          {tab !== 'compare' && <>
            <p>İlk 3 grup için tarih sınırı yok. 4–6. gruplar için <time dateTime={plan.fillThrough}>{shortDate.format(atDate(plan.fillThrough))}</time> son gün.</p>
            {plan.nextWorkingDay && <p><time dateTime={plan.nextWorkingDay}>{shortDate.format(atDate(plan.nextWorkingDay))}</time> yalnızca randevuya hazır hastalar için.</p>}
          </>}
        </div>
      </header>
      <nav className="phantom-tabs phantom-plan-tabs" aria-label="Plan görünümleri">
        <button type="button" aria-current={tab === 'patients' ? 'page' : undefined} onClick={() => showTab('patients')}>
          <UsersThree size={19} aria-hidden /> Hasta sırası
        </button>
        <button type="button" aria-current={tab === 'calendar' ? 'page' : undefined} onClick={() => showTab('calendar')}>
          <CalendarBlank size={19} aria-hidden /> Takvim
        </button>
        <button type="button" aria-current={tab === 'compare' ? 'page' : undefined} onClick={() => showTab('compare')}>
          <ArrowsLeftRight size={19} aria-hidden /> Karşılaştır
        </button>
      </nav>
      {(tab === 'calendar' || tab === 'patients') && <div className="phantom-tabs phantom-version-tabs" role="group" aria-label="Taslak sürümü">
        <button type="button" aria-pressed={version === 'current'} onClick={() => setVersion('current')}>İlk taslak</button>
        <button type="button" aria-pressed={version === 'threeDays'} onClick={() => setVersion('threeDays')}>3 gün sınırı</button>
        <button type="button" aria-pressed={version === 'sevenDays'} onClick={() => setVersion('sevenDays')}>7 gün sınırı</button>
        <button type="button" aria-pressed={version === 'mean'} onClick={() => setVersion('mean')}>Dengeli taslak</button>
      </div>}
      {tab === 'compare' ? <PlanComparison baseline={baseline} update={searchUpdate} mode={comparisonMode} onMode={setComparisonMode} onOpen={showCalendar} />
        : version !== 'current' && !comparison ? <p className="panel phantom-compare-summary" role="status">{searchUpdate && 'error' in searchUpdate
          ? 'Bu taslak hesaplanamadı. İlk taslağı açabilir veya Karşılaştır görünümüne dönebilirsiniz.'
          : searchUpdate && 'checked' in searchUpdate ? `Taslak hesaplanıyor… %${Math.floor(100 * searchUpdate.checked / searchUpdate.total)}` : 'Taslak hesaplanıyor…'}</p>
        : tab === 'patients' ? <>
        <RankingStatus pending={plan.treatmentToReview} hasPatients={plan.rankingPatients.length > 0}
          usesTreatmentDates={plan.usesTreatmentDates} onReview={() => showTab('treatment')} />
        {groupOrder.map(group => <DemandGroup key={group} id={group} entries={plan.groups[group]}
          readyLab={plan.activeReadyLab} onDate={showDate} onEdit={setEditing} />)}
      </>
        : <PhantomTimeline plan={plan} records={records} date={date} today={today} onDate={setSelected} onEdit={setEditing} />}
      </>}
    </main>
    {editing && <EstimateEditor key={editing.patient.id} entry={editing} estimate={estimates[editing.patient.id]}
      onClose={() => setEditing(undefined)} onSave={estimate => {
        const next = { ...estimates, [editing.patient.id]: estimate };
        sessionStorage.setItem(estimatesKey, JSON.stringify(next));
        setEstimates(next);
        setEditing(undefined);
      }} />}
  </div>;
}

const snapshot = loadPreview();
createRoot(document.getElementById('root')!).render(snapshot ? <PhantomCalendar {...snapshot} />
  : <main className="phantom-main"><h1>Taslak takvim</h1>
    <p className="form-intro">{sessionStorage.getItem(bootSnapshotKey) ? 'Telefon kayıtları açılamadı.' : 'Telefon kayıtlarının yüklendiği önizleme sekmesini açın.'}</p>
  </main>);
