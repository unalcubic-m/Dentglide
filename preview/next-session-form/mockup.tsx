import { CalendarBlank, ClipboardText, ListChecks, ShieldCheck, SquaresFour, UsersThree } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import App, { Brand } from '../../src/App';
import { BookingOffer } from '../../src/components/BookingOffer';
import { Empty, PageHeader } from '../../src/components/ui';
import { getBookingDurations } from '../../src/domain/booking-durations';
import { addDays, localDate } from '../../src/domain/dates';
import { labReturnsRoute, labReturnsView } from '../../src/domain/lab-returns';
import { type NextSession, type Patient, type RecordChange, type Records, type Visit } from '../../src/domain/model';
import { canRecordNextSession, deleteAppointment, newlyBookablePatients, saveVisitOutcome } from '../../src/domain/workflows';
import { t } from '../../src/i18n';
import { finishRoute, openRoute, useAppRoute } from '../../src/navigation';
import { AppointmentDetail } from '../../src/screens/Appointment';
import { WaitForm } from '../../src/screens/PatientForms';
import { fictionalRecords } from '../../src/storage/fixtures';
import '../../src/theme.css';
import NextSessionCard, { SessionEditor } from './NextSessionCard';
import PlanningPreview, { missingRoute, missingSessionView } from './PlanningPreview';
import { patientSession, savePatientSession } from './missing-sessions';
import { NextSessionPreviewRepository } from './records';

const storageKey = 'akisync-next-session-form-fictional-v1';
const firstVisit = !sessionStorage.getItem(storageKey);
if (firstVisit) {
  const sample = fictionalRecords();
  const yesterday = addDays(localDate(), -1);
  const titles = ['İmplant ölçüsü', 'Kron hazırlığı', 'Protez kontrolü'];
  sample.appointments = sample.appointments.filter((item): item is Visit => item.kind === 'Visit').slice(0, 3)
    .map((visit, index) => ({ ...visit, date: yesterday, title: titles[index], notes: '', status: index === 0 ? 'Completed' : 'Scheduled' }));
  sample.alerts = [];
  sessionStorage.setItem(storageKey, JSON.stringify(sample));
}
const repository = new NextSessionPreviewRepository(sessionStorage, storageKey);
const tabs = [
  ['today', 'Today', SquaresFour], ['patients', 'Patients', UsersThree], ['calendar', 'Calendar', CalendarBlank],
  ['planning', 'Planning', ListChecks], ['work', 'Work', ClipboardText],
] as const;

function PatientSessionForm({ patientId, records, save }: {
  patientId: string; records: Records; save: (change: RecordChange) => Promise<void>;
}) {
  const [context] = useState(() => patientSession(records, patientId, localDate()));
  const close = () => finishRoute(missingRoute);
  return <div className="mobile-record-form">
    <PageHeader title={context?.patient.name ?? t('Next session')} back={missingRoute} />
    {context ? <SessionEditor saved={context.nextSession} presets={getBookingDurations(records).presets}
      onDismiss={close} onSave={async plan => {
        await save(current => savePatientSession(current, context, plan, localDate()));
        close();
      }} /> : <Empty>Bu hasta için şu anda seans bilgisi girilemiyor.</Empty>}
  </div>;
}

function Mockup({ initial }: { initial: Records }) {
  const route = useAppRoute();
  const [records, setRecords] = useState(initial);
  const [path, query] = route.split('?');
  const params = new URLSearchParams(query);
  const from = params.get('from');
  const [, section, id, action] = path.split('/');
  const visit = records.appointments.find((row): row is Visit => row.kind === 'Visit' && row.id === id);
  const patient = records.patients.find(row => row.id === visit?.patientId);
  const [editing, setEditing] = useState<string | undefined>(firstVisit && id === 'demo-1' ? id : undefined);
  const [offer, setOffer] = useState<Patient[]>([]);
  const detailRef = useRef<HTMLDivElement>(null);
  const [cardSlot, setCardSlot] = useState<HTMLDivElement>();
  const onDetail = section === 'appointments' && !!visit && !action;
  const onFollowUp = section === 'appointments' && !!visit && action === 'complete' && (visit.status === 'Scheduled' || editing === visit.id);
  const onPlanning = path === '/planning';
  const onPatientForm = section === 'patients' && !!id && action === 'next-session';
  const today = localDate();
  const detailRoute = '/appointments/' + id + (query ? '?' + query : '');
  const back = from === 'calendar' ? '/calendar?date=' + visit?.date : from === 'patient' ? '/patients/' + visit?.patientId
    : from === missingSessionView ? '/planning?view=' + missingSessionView : from === labReturnsView ? labReturnsRoute : from === 'planning' ? '/planning'
    : from === 'today' ? '/today' : '/appointment-outcomes';

  // Place the prototype beside the real outcome component without changing the Android screen.
  useLayoutEffect(() => {
    if (!onDetail) return;
    const target = document.createElement('div');
    detailRef.current?.querySelector('.visit-outcome')?.after(target);
    setCardSlot(target);
    return () => target.remove();
  }, [onDetail, id]);

  useEffect(() => {
    if (!onDetail && !onFollowUp) {
      setEditing(undefined);
      setOffer([]);
    }
    void repository.load().then(setRecords);
  }, [route, onDetail, onFollowUp]);

  async function save(change: RecordChange) {
    const next = await repository.update(change);
    setRecords(next);
  }
  async function saveOutcome(change: RecordChange) {
    const next = await repository.update(change);
    setRecords(next);
    if (visit?.status === 'Scheduled' && canRecordNextSession(next, visit, today)) setEditing(visit.id);
    setOffer(newlyBookablePatients(records, next, today));
  }
  async function savePlan(nextSession: NextSession) {
    if (!visit) return;
    await save(current => ({ ...current, appointments: current.appointments.map(row => row.id === visit.id ? { ...row, nextSession } : row) }));
    setEditing(undefined);
  }

  if (!onPlanning && !onPatientForm && ((!onDetail && !onFollowUp) || !visit || !patient)) {
    return <App repository={repository} dataPanel={() => <p>{t('Fictional preview')}</p>} />;
  }
  const selectedTab = onPlanning || onPatientForm || from === missingSessionView || from === labReturnsView || from === 'planning' ? 'planning'
    : from === 'patient' ? 'patients' : from === 'calendar' ? 'calendar' : 'today';
  const saved = visit?.nextSession;
  const hasBooking = records.appointments.some(row => row.kind === 'Visit' && row.patientId === patient?.id
    && row.status === 'Scheduled' && row.date >= today);
  const canShowCard = visit?.status === 'Completed' && patient?.status === 'Active' && !hasBooking;
  return <div className="app-shell">
    <header className="mobile-header"><Brand /><span className="device-status"><ShieldCheck aria-hidden />{t('Fictional preview')}</span></header>
    <aside className="navigation"><div className="desktop-brand"><Brand /></div><nav aria-label={t('Main navigation')}>
      {tabs.map(([tab, label, Icon]) => <a key={tab} href={'#/' + tab} aria-current={tab === selectedTab ? 'page' : undefined}>
        <Icon aria-hidden weight={tab === selectedTab ? 'fill' : 'regular'} /><span>{t(label)}</span></a>)}
    </nav></aside>
    <main className="main" id="main-content"><div className="content">
      {onPlanning ? <PlanningPreview records={records} today={today} now={new Date()} view={params.get('view')} />
        : onPatientForm ? <PatientSessionForm key={id} patientId={id} records={records} save={save} />
        : patient && visit && (onFollowUp ? <WaitForm patient={patient} today={today} returnTo={detailRoute} completingVisit
        save={change => saveOutcome(current => change(saveVisitOutcome(current, visit, 'Completed')))} />
        : <div ref={detailRef}>
          <AppointmentDetail item={canShowCard ? { ...visit, nextSession: undefined } : visit} records={records} now={new Date()} back={back}
            followUpLink={path + '/complete' + (query ? '?' + query : '')} editLink={path + '/edit' + (query ? '?' + query : '')}
            outcomePending={visit.status === 'Scheduled' && visit.date < today} conflicts={[]} save={save} saveOutcome={saveOutcome}
            remove={() => save(current => deleteAppointment(current, visit.id))} onDeleted={() => finishRoute(back)} />
          {cardSlot && canShowCard && createPortal(<NextSessionCard key={visit.id} saved={saved}
            open={editing === visit.id} presets={getBookingDurations(records).presets} onOpen={() => setEditing(visit.id)}
            onDismiss={() => setEditing(undefined)} onSave={savePlan} />, cardSlot)}
        </div>)}
    </div></main>
    {offer.length > 0 && !editing && onDetail && <BookingOffer patients={offer} onDismiss={() => setOffer([])} onProceed={() => {
      const target = offer.length === 1 ? '/appointments/new?' + new URLSearchParams({ patient: offer[0].id, from: selectedTab }) : '/planning';
      setOffer([]);
      openRoute(target);
    }} />}
  </div>;
}

repository.load().then(initial => createRoot(document.getElementById('root')!).render(<Mockup initial={initial} />));
