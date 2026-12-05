import { CalendarBlank, ClipboardText, ListChecks, ShieldCheck, SquaresFour, UsersThree } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import App, { Brand } from '../../src/App';
import { BookingOffer } from '../../src/components/BookingOffer';
import { Empty, PageHeader } from '../../src/components/ui';
import { updateCallbacksForBookings } from '../../src/domain/booking-callbacks';
import { getBookingDurations } from '../../src/domain/booking-durations';
import { labRoute } from '../../src/domain/daily-lab';
import { addDays, localDate } from '../../src/domain/dates';
import { labReturnsRoute, labReturnsView } from '../../src/domain/lab-returns';
import { type NextSession, type Patient, type RecordChange, type Records, type Visit } from '../../src/domain/model';
import { conflictAppointmentIds, pruneScheduleOverlapIgnores, scheduleConflicts } from '../../src/domain/schedule-conflicts';
import { canRecordNextSession, deleteAppointment, newlyBookablePatients, outstandingVisits, saveNextSession, saveVisitOutcome, upcomingVisits } from '../../src/domain/workflows';
import { t } from '../../src/i18n';
import { finishRoute, openRoute, readRoute, restoreScrollPosition, returnToPreviousRoute, useAppRoute } from '../../src/navigation';
import { AppointmentDetail } from '../../src/screens/Appointment';
import { outcomeReturnRoutes } from '../../src/screens/AppointmentOutcomes';
import { WaitForm } from '../../src/screens/PatientForms';
import { fictionalRecords } from '../../src/storage/fixtures';
import type { Repository } from '../../src/storage/repository';
import '../../src/theme.css';
import NextSessionCard, { SessionEditor } from './NextSessionCard';
import { AddPatientForm, PatientBackgroundEditor, PatientOverview } from './PatientOverview';
import PlanningPreview, { missingRoute, missingSessionView } from './PlanningPreview';
import { nextSessionEstimate, patientSession, savePatientSession } from './missing-sessions';
import { NextSessionPreviewRepository, planningButtonRecords, seedNextStepsExample, seedPlanningOutcomeExamples } from './records';

const planningButton = new URLSearchParams(location.search).get('variant') === 'planning-button';
const storageKey = planningButton ? 'dentglide-planning-button-fictional-v1' : 'dentglide-next-session-form-fictional-v1';
const firstVisit = !sessionStorage.getItem(storageKey);
if (firstVisit && planningButton) {
  sessionStorage.setItem(storageKey, JSON.stringify(planningButtonRecords()));
} else if (firstVisit) {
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
const appointmentReturnRoutes = new Map([
  ...outcomeReturnRoutes,
  ['patient-search', '/patients'], ['today', '/today'], ['planning', '/planning'],
  ['daily-lab', labRoute], [labReturnsView, labReturnsRoute], [missingSessionView, missingRoute], ['attention', '/attention'],
  ['calendar-conflicts', '/calendar-conflicts'], ['ignored-calendar-events', '/ignored-calendar-events'],
]);

function PatientSessionForm({ patientId, records, save, fromProfile }: {
  patientId: string; records: Records; save: (change: RecordChange) => Promise<void>; fromProfile: boolean;
}) {
  const [{ context, readyOnly }] = useState(() => {
    const readyOnly = planningButton && (!fromProfile || nextSessionEstimate(records, patientId).source === 'fallback');
    return { context: patientSession(records, patientId, localDate(), readyOnly), readyOnly };
  });
  const durations = getBookingDurations(records);
  const back = fromProfile ? `/patients/${patientId}` : missingRoute;
  const close = () => fromProfile ? returnToPreviousRoute(back) : finishRoute(back);
  return <div className="mobile-record-form">
    <PageHeader title={context?.patient.name ?? t('Next session')} back={back} />
    {context ? <SessionEditor saved={context.nextSession} presets={durations.presets}
      defaultEstimateMinutes={planningButton ? nextSessionEstimate(records, patientId).durationMinutes : undefined}
      onDismiss={close} onSave={async plan => {
        await save(current => savePatientSession(current, context, plan, localDate(), readyOnly));
        close();
      }} /> : <Empty>Bu hasta için şu anda seans bilgisi girilemiyor.</Empty>}
  </div>;
}

function Mockup({ initial }: { initial: Records }) {
  const route = useAppRoute();
  const [records, setRecords] = useState(initial);
  const [path, query] = route.split('?');
  const params = new URLSearchParams(query);
  const bookingPatientId = planningButton && path === '/appointments/new' && params.get('kind') !== 'block' ? params.get('patient') : null;
  const appRepository = useMemo<Repository>(() => {
    if (!bookingPatientId) return repository;
    return {
      async load() {
        const snapshot = await repository.load();
        if (!snapshot.patients.some(patient => patient.id === bookingPatientId)) return snapshot;
        const { durationMinutes } = nextSessionEstimate(snapshot, bookingPatientId);
        const { presets } = getBookingDurations(snapshot);
        const bookingPresets = presets.includes(durationMinutes) ? presets : [...presets, durationMinutes].sort((a, b) => a - b);
        // Supply the estimate to this booking form without persisting a preference or session plan.
        return { ...snapshot, bookingDurations: { presets: bookingPresets, defaultMinutes: durationMinutes } };
      },
      update: change => repository.update(change),
    };
  }, [bookingPatientId]);
  const from = params.get('from');
  const [, section, id, action] = path.split('/');
  const visit = records.appointments.find((row): row is Visit => row.kind === 'Visit' && row.id === id);
  const patient = records.patients.find(row => row.id === visit?.patientId);
  const [editing, setEditing] = useState<string | undefined>(!planningButton && firstVisit && id === 'demo-1' ? id : undefined);
  const [offer, setOffer] = useState<Patient[]>([]);
  const detailRef = useRef<HTMLDivElement>(null);
  const [cardSlot, setCardSlot] = useState<HTMLDivElement>();
  const onDetail = section === 'appointments' && !!visit && !action;
  const onFollowUp = section === 'appointments' && !!visit && action === 'complete' && (visit.status === 'Scheduled' || editing === visit.id);
  const onPlanning = path === '/planning';
  const onAddPatient = planningButton && path === '/patients/new';
  const onPatientForm = section === 'patients' && !!id && action === 'next-session';
  const profilePatient = planningButton && section === 'patients' ? records.patients.find(row => row.id === id) : undefined;
  const onPatientProfile = !!profilePatient && !action;
  const onPatientSummary = !!profilePatient && action === 'memory';
  const fromProfile = planningButton && from === 'patient';
  const now = new Date();
  const today = localDate(now);
  const detailRoute = '/appointments/' + id + (query ? '?' + query : '');
  const fromCalendar = from === 'calendar' || from === 'availability';
  const back = fromCalendar ? `/${from}?date=${visit?.date}` : appointmentReturnRoutes.get(from ?? '')
    ?? (visit && (planningButton || from === 'patient') ? '/patients/' + visit.patientId : '/appointment-outcomes');
  const fromBookingWarning = from === 'today' && (params.get('booking-warning') === '1' || params.get('lab-warning') === '1');

  useLayoutEffect(() => {
    if (planningButton && (onDetail || onFollowUp || onAddPatient || onPatientProfile || onPatientSummary || onPatientForm)) restoreScrollPosition();
  }, [route, onDetail, onFollowUp, onAddPatient, onPatientProfile, onPatientSummary, onPatientForm]);

  // Place the prototype beside the real outcome component without changing the Android screen.
  useLayoutEffect(() => {
    if (planningButton || !onDetail) return;
    const target = document.createElement('div');
    detailRef.current?.querySelector('.visit-outcome')?.after(target);
    setCardSlot(target);
    return () => target.remove();
  }, [onDetail, id]);

  useEffect(() => {
    setEditing(current => (onDetail || onFollowUp) && current === id ? current : undefined);
    if (!onDetail && !onFollowUp) setOffer([]);
    void repository.load().then(setRecords);
  }, [route, onDetail, onFollowUp, id]);

  async function persist(change: RecordChange) {
    const next = await repository.update(current => {
      const updated = change(current);
      return planningButton ? updateCallbacksForBookings(current, pruneScheduleOverlapIgnores(updated), localDate()) : updated;
    });
    setRecords(next);
    return next;
  }
  async function save(change: RecordChange) {
    await persist(change);
  }
  async function saveOutcome(change: RecordChange) {
    let previous = records;
    const next = await persist(current => {
      previous = current;
      return change(current);
    });
    const savedOn = localDate();
    if (visit?.status === 'Scheduled' && readRoute() === route && canRecordNextSession(next, visit, savedOn)) setEditing(visit.id);
    setOffer(newlyBookablePatients(previous, next, savedOn));
  }
  async function savePlan(nextSession: NextSession) {
    if (!visit) return;
    await save(current => planningButton ? saveNextSession(current, visit, nextSession, localDate())
      : { ...current, appointments: current.appointments.map(row => row.id === visit.id ? { ...row, nextSession } : row) });
    setEditing(undefined);
  }

  if (!onPlanning && !onAddPatient && !onPatientForm && !onPatientProfile && !onPatientSummary && ((!onDetail && !onFollowUp) || !visit || !patient)) {
    return <App key={bookingPatientId} repository={appRepository} dataPanel={() => <p>{t('Fictional preview')}</p>} />;
  }
  const selectedTab = onAddPatient || onPatientProfile || onPatientSummary || (onPatientForm && fromProfile) ? 'patients'
    : onPlanning || onPatientForm || from === missingSessionView || from === labReturnsView || from === 'planning' ? 'planning'
    : from === 'patient' || from === 'patient-search' ? 'patients'
      : fromCalendar || from === 'calendar-conflicts' || from === 'ignored-calendar-events' || (planningButton && !from) ? 'calendar' : 'today';
  const saved = visit?.nextSession;
  const hasBooking = records.appointments.some(row => row.kind === 'Visit' && row.patientId === patient?.id
    && row.status === 'Scheduled' && row.date >= today);
  const canShowCard = !planningButton && visit?.status === 'Completed' && patient?.status === 'Active' && !hasBooking;
  const showCompletionSheet = planningButton && onDetail && visit && editing === visit.id;
  const durations = getBookingDurations(records);
  const conflicts = planningButton && onDetail && visit ? scheduleConflicts(records, upcomingVisits(records, today, now))
    .filter(conflict => conflictAppointmentIds(conflict).includes(visit.id)) : [];
  return <div className="app-shell">
    <header className="mobile-header"><Brand /><span className="device-status"><ShieldCheck aria-hidden />{t('Fictional preview')}</span></header>
    <aside className="navigation"><div className="desktop-brand"><Brand /></div><nav aria-label={t('Main navigation')}>
      {tabs.map(([tab, label, Icon]) => <a key={tab} href={'#/' + tab} aria-current={tab === selectedTab ? 'page' : undefined}>
        <Icon aria-hidden weight={tab === selectedTab ? 'fill' : 'regular'} /><span>{t(label)}</span></a>)}
    </nav></aside>
    <main className="main" id="main-content"><div className="content">
      {onPlanning ? <PlanningPreview records={records} today={today} now={now} view={params.get('view')} planningButton={planningButton} />
        : onAddPatient ? <AddPatientForm today={today} save={save} />
        : onPatientForm ? <PatientSessionForm key={route} patientId={id} records={records} save={save} fromProfile={fromProfile} />
        : onPatientProfile && profilePatient ? <PatientOverview key={route} patient={profilePatient} records={records} today={today}
          upcoming={upcomingVisits(records, today, now)} outstanding={outstandingVisits(records, now)} save={save}
          focusedNote={records.notes.find(note => note.id === params.get('note') && note.patientId === profilePatient.id)?.id}
          back={from === labReturnsView ? labReturnsRoute : undefined} openFollowUps={from === labReturnsView && params.get('view') === 'follow-up'} />
        : onPatientSummary && profilePatient ? <PatientBackgroundEditor key={profilePatient.id} patient={profilePatient} save={save} />
        : patient && visit && (onFollowUp ? <WaitForm patient={patient} today={today} returnTo={detailRoute} completingVisit
        save={change => saveOutcome(current => change(saveVisitOutcome(current, visit, 'Completed')))} />
        : <div ref={detailRef}>
          <AppointmentDetail key={visit.id} item={canShowCard ? { ...visit, nextSession: undefined } : visit} records={records} now={now} back={back}
            followUpLink={path + '/complete' + (query ? '?' + query : '')} editLink={path + '/edit' + (query ? '?' + query : '')}
            fromBookingWarning={fromBookingWarning} outcomePending={outstandingVisits(records, now).some(row => row.id === visit.id)}
            conflicts={conflicts} save={save} saveOutcome={saveOutcome}
            remove={() => save(current => deleteAppointment(current, visit.id))} onDeleted={() => finishRoute(back)} />
          {cardSlot && canShowCard && createPortal(<NextSessionCard key={visit.id} saved={saved}
            open={editing === visit.id} presets={durations.presets} onOpen={() => setEditing(visit.id)}
            onDismiss={() => setEditing(undefined)} onSave={savePlan} />, cardSlot)}
        </div>)}
    </div></main>
    {showCompletionSheet && <SessionEditor key={visit.id} sheet presets={durations.presets}
      defaultEstimateMinutes={nextSessionEstimate(records, visit.patientId).durationMinutes}
      onDismiss={() => setEditing(undefined)} onSave={savePlan} />}
    {offer.length > 0 && !editing && onDetail && <BookingOffer patients={offer} onDismiss={() => setOffer([])} onProceed={() => {
      const target = offer.length === 1 ? '/appointments/new?' + new URLSearchParams({ patient: offer[0].id, from: selectedTab }) : '/planning';
      setOffer([]);
      openRoute(target);
    }} />}
  </div>;
}

async function startMockup() {
  const outcomeExamplesKey = storageKey + '-pending-outcome-examples';
  const needsExamples = planningButton && !sessionStorage.getItem(outcomeExamplesKey);
  const hadCompletedExamples = sessionStorage.getItem(storageKey + '-completed-visit-examples') !== null;
  const nextStepsExampleKey = storageKey + '-next-steps-example';
  const needsNextStepsExample = planningButton && !sessionStorage.getItem(nextStepsExampleKey);
  const initial = needsExamples || needsNextStepsExample
    ? await repository.update(records => {
      const withOutcomes = needsExamples ? seedPlanningOutcomeExamples(records, !hadCompletedExamples) : records;
      return needsNextStepsExample ? seedNextStepsExample(withOutcomes) : withOutcomes;
    })
    : await repository.load();
  if (needsExamples) sessionStorage.setItem(outcomeExamplesKey, 'true');
  if (needsNextStepsExample) sessionStorage.setItem(nextStepsExampleKey, 'true');
  createRoot(document.getElementById('root')!).render(<Mockup initial={initial} />);
}

void startMockup();
