import { ArrowRight, CaretDown, CaretRight, ClipboardText, FileText, NotePencil, type Icon } from '@phosphor-icons/react';
import { useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { Empty, Field, newId, Options, PageHeader, path, RecordForm, value } from '../../src/components/ui';
import { formatDuration } from '../../src/domain/availability';
import { patientStatuses, priorities, type Patient, type RecordChange, type Task } from '../../src/domain/model';
import { openTasks } from '../../src/domain/workflows';
import { getLocale, LocalizedError, t } from '../../src/i18n';
import { finishRoute, returnToPreviousRoute } from '../../src/navigation';
import PatientDetail from '../../src/screens/PatientDetail';
import { nextSessionEstimate, patientSession } from './missing-sessions';
import './patient-overview.css';

type ProfileProps = ComponentProps<typeof PatientDetail>;
type Save = (change: RecordChange) => Promise<void>;
const backgroundLabel = () => getLocale() === 'tr' ? 'Hasta hakkında' : 'About the patient';

function NextStepRow({ icon: Icon, title, detail, to }: { icon: Icon; title: string; detail?: string; to?: string }) {
  const content = <>
    <span className="patient-profile-history-icon"><Icon size={18} aria-hidden /></span>
    <span className="patient-profile-history-text" style={{ overflowWrap: 'anywhere' }}>
      <strong>{title}</strong>
      {detail && <small>{detail}</small>}
    </span>
  </>;
  return <li>{to ? <a className="patient-profile-history-row" href={path(to)}>{content}<CaretRight size={15} aria-hidden /></a>
    : <div className="patient-profile-history-row">{content}</div>}</li>;
}

function taskRow(task: Task) {
  const detail = task.blocks ? `${t('Task')} · ${t('Blocks booking')}` : t('Task');
  return <NextStepRow key={task.id} icon={ClipboardText} title={task.title} detail={detail} to={`/tasks/${task.id}?from=patient`} />;
}

function NextSteps({ patient, records, today, upcoming }: Pick<ProfileProps, 'patient' | 'records' | 'today' | 'upcoming'>) {
  const heading = useId();
  const turkish = getLocale() === 'tr';
  const title = turkish ? 'Sonraki adımlar' : 'Next steps';
  const estimate = nextSessionEstimate(records, patient.id);
  const hasPlan = estimate.source === 'saved';
  const editable = patientSession(records, patient.id, today, !hasPlan);
  const appointment = upcoming.find(visit => visit.patientId === patient.id);
  const sessionRoute = `/patients/${patient.id}/next-session?from=patient`;
  const sessionTarget = appointment ? `/appointments/${appointment.id}?from=patient` : editable ? sessionRoute : undefined;
  const tasks = openTasks(records.tasks).filter(task => task.patientId === patient.id)
    .sort((a, b) => a.title.localeCompare(b.title, getLocale()));
  const session = hasPlan ? <NextStepRow icon={NotePencil} title={`${estimate.purpose} · ${formatDuration(estimate.durationMinutes)}`}
    detail={appointment ? `${t('Next session')} · ${t('Scheduled')}` : t('Next session')} to={sessionTarget} />
    : editable ? <NextStepRow icon={NotePencil} title={turkish ? 'Seans bilgisi ekle' : 'Add next-session details'} to={sessionRoute} /> : null;

  return <>
    {(session || tasks.length > 0) && <section className="patient-profile-section" aria-labelledby={heading}>
      <h2 id={heading}>{title}</h2>
      <ul className="panel patient-profile-history">
        {tasks.filter(task => task.blocks).map(taskRow)}
        {session}
        {tasks.filter(task => !task.blocks).map(taskRow)}
      </ul>
    </section>}
    {patient.nextAction && <details className="panel patient-profile-group patient-profile-section">
      <summary><FileText size={18} aria-hidden /><strong>{turkish ? 'Eski not' : 'Previous note'}</strong><CaretDown size={16} aria-hidden /></summary>
      <div className="patient-profile-group-content"><p className="preserve">{patient.nextAction}</p></div>
    </details>}
  </>;
}

export function PatientOverview(props: ProfileProps) {
  const profile = useRef<HTMLDivElement>(null);
  const [overview, setOverview] = useState<HTMLDivElement>();
  useLayoutEffect(() => {
    // Mount the preview section inside the existing Özet tab so the rest of the profile uses its regular screens.
    const panel = profile.current?.querySelector('#patient-panel-overview');
    if (!panel) return;
    const target = document.createElement('div');
    panel.prepend(target);
    setOverview(target);
    return () => target.remove();
  }, []);

  return <div ref={profile} className="patient-overview-preview">
    <PatientDetail {...props} patient={{ ...props.patient, nextAction: '' }} />
    {overview && createPortal(<>
      <NextSteps {...props} />
      <PatientBackground patient={props.patient} />
    </>, overview)}
  </div>;
}

function PatientBackground({ patient }: { patient: Patient }) {
  const turkish = getLocale() === 'tr';
  return <section className="patient-profile-section">
    <div className="patient-profile-section-heading">
      <h2>{backgroundLabel()}</h2>
      <a href={path(`/patients/${patient.id}/memory`)} className="patient-profile-text-link"
        aria-label={turkish ? 'Hasta hakkında alanını düzenle' : 'Edit patient background'}>
        {t('Edit')}<ArrowRight size={15} aria-hidden />
      </a>
    </div>
    <div className="panel patient-profile-summary">
      {patient.summary ? <p className="preserve">{patient.summary}</p>
        : <Empty>{turkish ? 'Hasta hakkında bilgi girilmedi.' : 'No background recorded.'}</Empty>}
    </div>
  </section>;
}

function PatientBackgroundField({ summary, required = false }: { summary?: string; required?: boolean }) {
  const example = getLocale() === 'tr' ? 'Örn. 5 kron yaptırmak istiyor. Dr. Yılmaz yönlendirdi.'
    : 'e.g. Wants five crowns. Referred by Dr. Yılmaz.';
  return <Field label={backgroundLabel()}>
    <textarea name="summary" rows={required ? 3 : 5} defaultValue={summary} placeholder={example} required={required} maxLength={20_000} />
  </Field>;
}

export function AddPatientForm({ today, save }: { today: string; save: Save }) {
  const back = '/patients';
  return <div className="patient-create-preview">
    <PageHeader title={t('Add patient')} back={back} />
    <RecordForm cancel={back} submit={t('Save patient')} onSave={async data => {
      const summary = value(data, 'summary');
      if (!summary) {
        const message = 'Enter the patient’s background.';
        throw new LocalizedError(message, () => getLocale() === 'tr' ? 'Hasta hakkında bilgi girin.' : message);
      }
      const patient: Patient = {
        id: newId(), createdOn: today, name: value(data, 'name'), phone: value(data, 'phone'), email: '', summary, nextAction: '',
        status: value(data, 'status') as Patient['status'], priority: value(data, 'priority') as Patient['priority'],
        priorityNote: value(data, 'priorityNote'),
      };
      await save(records => ({ ...records, patients: [...records.patients, patient] }));
      finishRoute(`/patients/${patient.id}`);
    }}>
      <Field label={t('Full name')}><input name="name" autoComplete="off" required maxLength={255} /></Field>
      <div className="form-grid">
        <Field label={t('Phone')}><input type="tel" name="phone" maxLength={255} /></Field>
        <Field label={t('Status')}><select name="status" defaultValue="Active"><Options values={patientStatuses} /></select></Field>
      </div>
      <PatientBackgroundField required />
      <Field label={t('Priority')}><select name="priority" defaultValue="Normal"><Options values={priorities} /></select></Field>
      <Field label={t('Priority note')}><textarea name="priorityNote" maxLength={20_000} /></Field>
    </RecordForm>
  </div>;
}

export function PatientBackgroundEditor({ patient, save }: { patient: Patient; save: Save }) {
  const back = `/patients/${patient.id}`;
  return <>
    <PageHeader title={backgroundLabel()} subtitle={patient.name} back={back} />
    <RecordForm cancel={back} onSave={async data => {
      await save(records => ({ ...records, patients: records.patients.map(item => item.id === patient.id
        ? { ...item, summary: value(data, 'summary') } : item) }));
      returnToPreviousRoute(back);
    }}>
      <PatientBackgroundField summary={patient.summary} />
    </RecordForm>
  </>;
}
