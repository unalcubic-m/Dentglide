import {
  CalendarBlank, CalendarPlus, CaretRight, ClipboardText, Flask, ListChecks, MagnifyingGlass, NotePencil,
  Plus, ShieldCheck, SquaresFour, UserCircle, UsersThree,
} from '@phosphor-icons/react';
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import App, { Brand } from '../../src/App';
import { ButtonLink, Empty, Field, navigate, newId, Options, PageHeader, path, Pill, RecordForm, Section, value } from '../../src/components/ui';
import { labRoute } from '../../src/domain/daily-lab';
import { formatDate, localDate } from '../../src/domain/dates';
import { labReturnsRoute, labReturnsView, returnedLabPatients } from '../../src/domain/lab-returns';
import { patientStatuses, priorities, type Patient, type Records } from '../../src/domain/model';
import { missingNextSessionsRoute, missingNextSessionsView } from '../../src/domain/next-sessions';
import { outstandingVisits, planningCandidates, searchPatients, upcomingVisits } from '../../src/domain/workflows';
import { getLocale, lastSeen, t } from '../../src/i18n';
import { readRoute, restoreScrollPosition, useAppRoute, useRouteField } from '../../src/navigation';
import { LabReturnList } from '../../src/screens/LabReturns';
import { Planning } from '../../src/screens/Operations';
import PatientDetail from '../../src/screens/PatientDetail';
import '../../src/theme.css';
import {
  assignedPatients, bookingRepository, getSnapshot, labCheckRepository, patientStatus, repository, savePatient, subscribe,
  type Assignment, type PatientStatus,
} from './records';
import PatientImportPreview from './PatientImportPreview';
import './mockup.css';

const assignedRoute = '/planning?view=assigned';
const tabs = [
  ['today', 'Today', SquaresFour], ['patients', 'Patients', UsersThree], ['calendar', 'Calendar', CalendarBlank],
  ['planning', 'Planning', ListChecks], ['work', 'Work', ClipboardText],
] as const;

function text(english: string, turkish: string) { return getLocale() === 'tr' ? turkish : english; }
function statusLabel(status: PatientStatus) { return status === 'Assigned' ? text('Assigned', 'Atanan') : t(status); }
function queueLabel() { return text('Assigned patients', 'Atanan hastalar'); }
function dateLabel() { return text('Assignment date', 'Atanma tarihi'); }

function AssignmentDate({ assignedOn }: { assignedOn?: string }) {
  return assignedOn
    ? <>{dateLabel()} · <time dateTime={assignedOn}>{formatDate(assignedOn, { day: 'numeric', month: 'short', year: 'numeric' })}</time></>
    : <>{text('Assignment date missing', 'Atanma tarihi girilmedi')}</>;
}

function Shell({ tab, children }: { tab: 'planning' | 'patients'; children: ReactNode }) {
  const route = useAppRoute();
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    restoreScrollPosition();
    const heading = main.current?.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [route]);
  return <div className="app-shell">
    <a className="skip" href="#main-content" onClick={event => { event.preventDefault(); main.current?.focus(); }}>
      {t('Skip to content')}
    </a>
    <header className="mobile-header"><Brand /><span className="device-status"><ShieldCheck aria-hidden />{t('Fictional preview')}</span></header>
    <aside className="navigation">
      <div className="desktop-brand"><Brand /></div>
      <nav aria-label={t('Main navigation')}>{tabs.map(([id, label, Icon]) => <a
        key={id} href={path('/' + id)} aria-current={tab === id ? 'page' : undefined}>
        <Icon aria-hidden weight={tab === id ? 'fill' : 'regular'} /><span>{t(label)}</span>
      </a>)}</nav>
    </aside>
    <main id="main-content" ref={main} tabIndex={-1} className="main">
      <div className="content"><div key={route}>{children}</div></div>
    </main>
  </div>;
}

function ScheduleLink({ patient, from }: { patient: Patient; from?: 'planning' }) {
  const query = new URLSearchParams({ patient: patient.id });
  if (from) query.set('from', from);
  return <a className="planning-book-action" href={path('/appointments/new?' + query)}
    aria-label={t('Schedule an appointment for {name}', { name: patient.name })}>
    <CalendarPlus size={17} aria-hidden />{t('Schedule visit')}
  </a>;
}

function PreviewPlanning({ records, today, count }: { records: Records; today: string; count: number }) {
  const ready = planningCandidates(records, today);
  const labLabel = t('Patients with work returned from lab');
  const missingLabel = t('Patients missing next-session details');
  return <>
    <header className="page-header planning-header">
      <div><h1>{t('Planning')}</h1><p role="status">{t('{count} ready to book', { count: ready.length })}</p></div>
      <div className="planning-filters">
        <a className="icon-button" href={path(missingNextSessionsRoute)} aria-label={missingLabel} title={missingLabel}><NotePencil size={22} aria-hidden /></a>
        <a className="icon-button planning-lab-filter" href={path(labReturnsRoute)} aria-label={labLabel} title={labLabel}><Flask size={22} aria-hidden /></a>
      </div>
    </header>
    <a className="panel assigned-queue-link" href={path(assignedRoute)}>
      <span className="compact-row-icon" aria-hidden><UsersThree size={19} /></span>
      <strong>{queueLabel()}</strong>
      <Pill tone="blue">{count}</Pill><CaretRight size={16} aria-hidden />
    </a>
    {ready.length ? <ul className="panel compact-list planning-list" aria-label={t('Ready to book')}>
      {ready.map(({ patient, seenOn, elapsedDays }) => <li key={patient.id} className="compact-list-row planning-patient-row">
        <a className="compact-row-link" href={path('/patients/' + patient.id)}>
          <span className="compact-row-content">
            <strong>{patient.name}</strong>
            {patient.priority !== 'Normal' && <small className="planning-priority">{t(patient.priority)}</small>}
            {seenOn && <small>{lastSeen(elapsedDays)}</small>}
            {patient.nextAction && <small>{patient.nextAction}</small>}
          </span>
        </a>
        <ScheduleLink patient={patient} from="planning" />
      </li>)}
    </ul> : <div className="panel"><Empty>{t('No patients ready to book.')}</Empty></div>}
  </>;
}

function AssignedQueue({ patients, assignments }: {
  patients: Patient[]; assignments: ReturnType<typeof getSnapshot>['assignments'];
}) {
  return <>
    <PageHeader title={queueLabel()} back="/planning"
      action={<ButtonLink to="/patients/new?from=assigned" secondary icon={Plus}>{t('Add patient')}</ButtonLink>} />
    {patients.length ? <ul className="panel compact-list planning-list" aria-label={queueLabel()}>
      {patients.map(patient => <li key={patient.id} className="compact-list-row planning-patient-row">
        <a className="compact-row-link" href={path('/patients/' + patient.id + '?from=assigned')}>
          <span className="compact-row-content">
            <strong>{patient.name}</strong>
            <small><AssignmentDate assignedOn={assignments[patient.id]?.assignedOn} /></small>
          </span>
        </a>
        <ScheduleLink patient={patient} from="planning" />
      </li>)}
    </ul> : <div className="panel"><Empty>{text('No patients are waiting for an invitation.', 'Davet bekleyen hasta yok.')}</Empty></div>}
  </>;
}

function PreviewLabReturns({ records, assignments, today, now }: ReturnType<typeof getSnapshot> & { today: string; now: Date }) {
  const { blocked, ready, booked } = returnedLabPatients(records, today, now);
  const assigned = blocked.filter(({ patient }) => assignments[patient.id]?.waiting);
  if (!assigned.length) return <Planning records={records} today={today} now={now} labOnly missingSessionsActive={false} />;

  const assignedJobs = new Set(assigned.flatMap(({ jobs }) => jobs.map(job => job.id)));
  const label = t('Patients with work returned from lab');
  return <>
    <header className="page-header planning-header">
      <div><h1>{t('Planning')}</h1><p role="status">{label}</p></div>
      <button className="icon-button planning-lab-filter" type="button" aria-label={label} title={label}
        aria-pressed onClick={() => navigate('/planning')}><Flask size={22} weight="fill" aria-hidden /></button>
    </header>
    {ready.length + booked.length + blocked.length > assigned.length && <LabReturnList today={today} now={now}
      records={{ ...records, waits: records.waits.filter(job => !assignedJobs.has(job.id)) }} />}
    <Section title={queueLabel()}>
      <ul className="panel compact-list">
        {assigned.map(({ patient, jobs }) => <li key={patient.id} className="compact-list-row planning-patient-row returned-patient">
          <a className="compact-row-link" href={path('/patients/' + patient.id + '?view=profile')}>
            <span className="compact-row-content">
              <strong>{patient.name}</strong>
              {jobs.map(job => <small key={job.id}>{job.title} · {formatDate(job.endedOn)}</small>)}
            </span>
            <CaretRight size={17} className="planning-session-icon" aria-hidden />
          </a>
        </li>)}
      </ul>
    </Section>
  </>;
}

function PatientDirectory({ records, assignments }: ReturnType<typeof getSnapshot>) {
  const [query, setQuery] = useRouteField('search', '');
  const [chosenStatus, setStatus] = useRouteField<string | undefined>('status', undefined);
  const status = chosenStatus ?? (query.trim() ? 'All' : 'Active');
  const patients = searchPatients(records, query, 'All').filter(patient =>
    status === 'All' || patientStatus(patient, assignments[patient.id]) === status);
  return <>
    <PageHeader title={t('Patients')} action={<ButtonLink to="/patients/new" icon={Plus}>{t('Add patient')}</ButtonLink>} />
    <div className="patient-filters">
      <label className="search"><MagnifyingGlass aria-hidden /><input aria-label={t('Search patients')} type="search"
        placeholder={t('Search patients')} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <Field label={t('Status')}><select value={status} onChange={event => setStatus(event.target.value)}>
        <Options values={['All', ...patientStatuses]} /><option value="Assigned">{statusLabel('Assigned')}</option>
      </select></Field>
    </div>
    <p className="result-count" role="status">{t(patients.length === 1 ? '{count} patient' : '{count} patients', { count: patients.length })}</p>
    <div className="panel">
      {patients.map(patient => {
        const rowStatus = patientStatus(patient, assignments[patient.id]);
        const profile = '/patients/' + patient.id + (rowStatus === 'Assigned' ? '?view=profile' : '');
        return <a className="patient-row" key={patient.id} href={path(profile)}>
          <span className="avatar" aria-hidden>{patient.name.split(/\s+/).slice(0, 2).map(word => [...word][0]).join('')}</span>
          <span><strong>{patient.name}</strong><small>{patient.phone || patient.email || t('No contact details')}</small></span>
          <Pill tone={rowStatus === 'Active' ? 'green' : rowStatus === 'Assigned' ? 'blue' : 'neutral'}>{statusLabel(rowStatus)}</Pill><CaretRight aria-hidden />
        </a>;
      })}
      {!patients.length && <Empty>{t('No patients match these filters.')}</Empty>}
    </div>
  </>;
}

function AssignmentSummary({ patient, assignment, fromQueue }: { patient: Patient; assignment: Assignment; fromQueue: boolean }) {
  const patientPath = '/patients/' + patient.id;
  const edit = patientPath + '/edit' + (fromQueue ? '?from=assigned' : '');
  const profile = patientPath + '?view=profile&from=' + (fromQueue ? 'assigned' : 'assignment');
  const booking = '/appointments/new?' + new URLSearchParams(fromQueue ? { patient: patient.id, from: 'planning' } : { patient: patient.id });
  return <>
    <PageHeader title={patient.name} back={fromQueue ? assignedRoute : '/patients'}
      action={<ButtonLink to={edit} secondary>{t('Edit')}</ButtonLink>} />
    <div className="panel assigned-profile">
      <Pill tone="blue">{statusLabel('Assigned')}</Pill>
      <p><AssignmentDate assignedOn={assignment.assignedOn} /></p>
      {patient.phone && <p><a href={'tel:' + patient.phone} dir="ltr">{patient.phone}</a></p>}
      {patient.summary && <p className="preserve">{patient.summary}</p>}
    </div>
    <div className="assigned-profile-actions">
      <ButtonLink to={booking} icon={CalendarPlus}>{t('New appointment')}</ButtonLink>
      <ButtonLink to={profile} secondary icon={UserCircle}>{text('Patient profile', 'Hasta profili')}</ButtonLink>
    </div>
  </>;
}

function FullAssignedProfile({ patient, records, today, now, back }: {
  patient: Patient; records: Records; today: string; now: Date; back: string;
}) {
  const profile = useRef<HTMLDivElement>(null);
  const [badges, setBadges] = useState<Element | null>(null);
  // Replace the shared profile's status badge inside this mockup.
  useLayoutEffect(() => {
    setBadges(profile.current?.querySelector('.patient-profile-identity .badges') ?? null);
  }, []);
  return <div className="assigned-full-profile" ref={profile}>
    <PatientDetail patient={patient} records={records} today={today} back={back}
      upcoming={upcomingVisits(records, today, now)} outstanding={outstandingVisits(records, now)}
      save={async change => { await repository.update(change); }} />
    {badges && createPortal(<Pill tone="blue">{statusLabel('Assigned')}</Pill>, badges)}
  </div>;
}

function PatientEditor({ patient, assignment, fromQueue, today }: {
  patient?: Patient; assignment?: Assignment; fromQueue: boolean; today: string;
}) {
  const [status, setStatus] = useState<PatientStatus>(patient ? patientStatus(patient, assignment) : 'Assigned');
  const [assignedOn, setAssignedOn] = useState(assignment?.assignedOn ?? '');
  const profile = patient ? '/patients/' + patient.id + (fromQueue ? '?from=assigned' : '') : '/patients';
  const back = patient ? profile : fromQueue ? assignedRoute : '/patients';
  return <>
    <PageHeader title={t(patient ? 'Edit patient' : 'Add patient')} back={back} />
    <RecordForm cancel={back} submit={t('Save patient')} onSave={async data => {
      const fields = {
        id: patient?.id ?? newId(), createdOn: today, nextAction: '', ...patient,
        name: value(data, 'name'), phone: value(data, 'phone'), email: value(data, 'email'),
        status: patient?.status ?? 'Active' as const, priority: value(data, 'priority') as Patient['priority'],
        priorityNote: value(data, 'priorityNote'), summary: value(data, 'summary'),
      };
      savePatient(fields, status, assignedOn || undefined);
      navigate(fromQueue ? assignedRoute : '/patients/' + fields.id);
    }}>
      <Field label={t('Full name')}><input name="name" autoComplete="off" defaultValue={patient?.name} required maxLength={255} /></Field>
      <div className="form-grid">
        <Field label={t('Phone')}><input name="phone" type="tel" defaultValue={patient?.phone} maxLength={255} /></Field>
        {patient && <Field label={t('Email')}><input name="email" type="email" defaultValue={patient.email} maxLength={255} /></Field>}
        <Field label={t('Status')}><select name="status" value={status} onChange={event => setStatus(event.target.value as PatientStatus)}>
          <Options values={patientStatuses} /><option value="Assigned">{statusLabel('Assigned')}</option>
        </select></Field>
        {(status === 'Assigned' || assignment) && <Field label={dateLabel()}><input
          name="assignedOn" type="date" max={today} value={assignedOn} onChange={event => setAssignedOn(event.target.value)} /></Field>}
        <Field label={t('Priority')}><select name="priority" defaultValue={patient?.priority ?? 'Normal'}><Options values={priorities} /></select></Field>
      </div>
      <Field label={t('Priority note')}><input name="priorityNote" defaultValue={patient?.priorityNote} maxLength={20_000} /></Field>
      <Field label={t('About the patient')}><textarea name="summary" rows={3} defaultValue={patient?.summary} maxLength={20_000} /></Field>
    </RecordForm>
  </>;
}

function subscribeRoute(listener: () => void) {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}

function Mockup() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);
  const route = useSyncExternalStore(subscribeRoute, readRoute);
  const [pathname, query] = route.split('?');
  const params = new URLSearchParams(query);
  const [section, id, action] = pathname.slice(1).split('/');
  const now = new Date();
  const today = localDate(now);
  if (section === 'planning') {
    const view = params.get('view');
    const patients = assignedPatients(snapshot);
    return <Shell tab="planning">
      {view === 'assigned' ? <AssignedQueue patients={patients} assignments={snapshot.assignments} />
        : view === labReturnsView ? <PreviewLabReturns {...snapshot} today={today} now={now} />
        : view === missingNextSessionsView ? <Planning records={snapshot.records} today={today} now={now} labOnly={false} missingSessionsActive />
        : <PreviewPlanning records={snapshot.records} today={today} count={patients.length} />}
    </Shell>;
  }
  if (section === 'patients') {
    const patient = snapshot.records.patients.find(row => row.id === id);
    const assignment = snapshot.assignments[id];
    const fromQueue = params.get('from') === 'assigned';
    if (!id) return <Shell tab="patients"><PatientDirectory {...snapshot} /></Shell>;
    if (id === 'new' || (patient && action === 'edit')) {
      return <Shell tab={fromQueue ? 'planning' : 'patients'}>
        <PatientEditor patient={patient} assignment={assignment} fromQueue={fromQueue} today={today} />
      </Shell>;
    }
    if (patient && !action && assignment?.waiting) {
      const profileBack = fromQueue ? pathname + '?from=assigned' : params.get('from') === 'assignment' ? pathname : '/patients';
      return <Shell tab={fromQueue ? 'planning' : 'patients'}>
        {params.get('view') === 'profile'
          ? <FullAssignedProfile patient={patient} records={snapshot.records} today={today} now={now} back={profileBack} />
          : <AssignmentSummary patient={patient} assignment={assignment} fromQueue={fromQueue} />}
      </Shell>;
    }
  }
  const booking = pathname === '/appointments/new' && params.get('kind') !== 'block';
  return <App repository={booking ? bookingRepository : pathname === labRoute ? labCheckRepository : repository}
    dataPanel={({ records, today, refresh }) => <>
      <PageHeader title={t('Preview data')} back="/work" />
      <PatientImportPreview records={records} today={today} refresh={refresh} />
    </>} />;
}

createRoot(document.getElementById('root')!).render(<Mockup />);
