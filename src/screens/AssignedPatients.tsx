import { CalendarPlus, Plus, UserCircle } from '@phosphor-icons/react';
import { ButtonLink, Empty, PageHeader, path, PatientAssignmentDate, PatientStatusPill } from '../components/ui';
import type { Patient, Records } from '../domain/model';
import { assignedPatients, assignedPatientsRoute, assignedPatientsView } from '../domain/patient-management';
import { t } from '../i18n';

const origin = '?from=' + assignedPatientsView;
const profile = (patient: Patient) => '/patients/' + patient.id;
const booking = (patient: Patient) => '/appointments/new' + origin + '&patient=' + encodeURIComponent(patient.id);

export function AssignedPatientQueue({ records }: { records: Records }) {
  const patients = assignedPatients(records);
  return <>
    <PageHeader title={t('Assigned patients')} back="/planning"
      action={<ButtonLink to={'/patients/new' + origin} secondary icon={Plus}>{t('Add patient')}</ButtonLink>} />
    {patients.length ? <ul className="panel compact-list planning-list" aria-label={t('Assigned patients')}>
      {patients.map(patient => <li key={patient.id} className="compact-list-row planning-patient-row">
        <a className="compact-row-link" href={path(profile(patient) + origin)}>
          <span className="compact-row-content">
            <strong>{patient.name}</strong>
            <small><PatientAssignmentDate assignedOn={patient.assignedOn} /></small>
          </span>
        </a>
        <a className="planning-book-action" href={path(booking(patient))}
          aria-label={t('Schedule an appointment for {name}', { name: patient.name })}>
          <CalendarPlus size={17} aria-hidden />{t('Schedule visit')}
        </a>
      </li>)}
    </ul> : <div className="panel"><Empty>{t('No patients are waiting for an invitation.')}</Empty></div>}
  </>;
}

export function AssignmentSummary({ patient }: { patient: Patient }) {
  return <>
    <PageHeader title={patient.name} back={assignedPatientsRoute}
      action={<ButtonLink to={profile(patient) + '/edit' + origin} secondary>{t('Edit')}</ButtonLink>} />
    <div className="panel assigned-summary">
      <PatientStatusPill status={patient.status} />
      <p><PatientAssignmentDate assignedOn={patient.assignedOn} /></p>
      {patient.phone && <p><a href={'tel:' + patient.phone} dir="ltr">{patient.phone}</a></p>}
      {patient.summary && <p className="preserve">{patient.summary}</p>}
    </div>
    <div className="assigned-summary-actions">
      <ButtonLink to={booking(patient)} icon={CalendarPlus}>{t('New appointment')}</ButtonLink>
      <ButtonLink to={profile(patient) + origin + '&view=profile'} secondary icon={UserCircle}>{t('Patient profile')}</ButtonLink>
    </div>
  </>;
}
