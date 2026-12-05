import { CalendarCheck } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { ButtonLink, Empty, Field, PageHeader, Pill, RecordForm, Section, value } from '../components/ui';
import { activeRankingGroups, draftRoster, type CalendarPlan } from '../domain/draft-plan';
import { isReviewDate } from '../domain/draft-review-dates';
import type { Patient, RecordChange, Records } from '../domain/model';
import { errorMessage, t } from '../i18n';

export const draftTreatmentDatesView = 'treatment-start-dates';
const reviewRoute = '/planning?view=' + draftTreatmentDatesView;

export function DraftDateStatus({ plan }: { plan?: CalendarPlan }) {
  const ranked = plan?.rankingPatients.length ?? 0;
  return <div className="draft-date-status panel padded">
    {plan && (ranked ? <>
      <strong>{t(plan.usesTreatmentDates ? '3 ranking factors in use' : '2 ranking factors in use')}</strong>
      <p>{t(plan.usesTreatmentDates ? 'Last completed appointment, patient priority and confirmed treatment start date.'
        : 'Last completed appointment and patient priority.')}</p>
      {plan.treatmentToReview > 0 && <p>{t('Treatment start dates awaiting confirmation: {count}', { count: plan.treatmentToReview })}</p>}
    </> : <p>{t('No active patients to rank.')}</p>)}
    <ButtonLink secondary to={reviewRoute} icon={CalendarCheck}>
      {t(plan?.treatmentToReview ? 'Complete missing dates' : 'Review treatment start dates')}
    </ButtonLink>
  </div>;
}

function TreatmentDateRow({ patient, confirmed, suggested, today, update }: {
  patient: Patient; confirmed?: string; suggested?: string; today: string; update: (date?: string) => Promise<void>;
}) {
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState('');
  async function removeConfirmation() {
    setClearing(true);
    setClearError('');
    try { await update(); }
    catch (error) { setClearError(errorMessage(error, 'Could not save. Try again.')); }
    finally { setClearing(false); }
  }
  return <li aria-label={patient.name}>
    <RecordForm submit={t('Confirm and save')} disabled={clearing} onSave={async data => {
      const date = value(data, 'startDate');
      if (!isReviewDate(date, today)) throw new Error('Choose a valid treatment start date on or before today.');
      await update(date);
    }} beforeSubmit={confirmed && <button type="button" className="button secondary" disabled={clearing}
      onClick={removeConfirmation}>{t('Remove confirmation')}</button>}>
      <strong>{patient.name}</strong>
      {!confirmed && suggested && <small>{t('Date from treatment record · Awaiting confirmation')}</small>}
      <Field label={t('Current treatment start date')}>
        <input type="date" name="startDate" min="0001-01-01" max={today} required defaultValue={confirmed ?? suggested} />
      </Field>
      {clearError && <p role="alert" className="form-error">{clearError}</p>}
    </RecordForm>
  </li>;
}

export function DraftTreatmentDates({ records, now, today, save }: {
  records: Records; now: Date; today: string; save: (change: RecordChange) => Promise<void>;
}) {
  const patients = draftRoster(records, now).filter(row => activeRankingGroups.includes(row.group))
    .map(row => row.patient).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const pending = patients.filter(patient => !isReviewDate(patient.confirmedTreatmentStartOn, today));
  const confirmed = patients.filter(patient => isReviewDate(patient.confirmedTreatmentStartOn, today));
  const recordedStarts = new Map<string, Set<string>>();
  for (const treatment of records.treatments) {
    if (treatment.status !== 'Active' || !isReviewDate(treatment.startedOn, today)) continue;
    const dates = recordedStarts.get(treatment.patientId) ?? new Set<string>();
    dates.add(treatment.startedOn);
    recordedStarts.set(treatment.patientId, dates);
  }
  const [feedback, setFeedback] = useState('');
  const section = useRef<HTMLDivElement>(null);
  const focusNext = useRef(false);
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    (section.current?.querySelector('input') ?? section.current)?.focus();
  }, [pending.length]);

  function row(patient: Patient) {
    const dates = recordedStarts.get(patient.id);
    const verified = isReviewDate(patient.confirmedTreatmentStartOn, today) ? patient.confirmedTreatmentStartOn : undefined;
    return <TreatmentDateRow key={patient.id} patient={patient} confirmed={verified} today={today}
      suggested={dates?.size === 1 ? [...dates][0] : undefined} update={async date => {
        focusNext.current = !!date !== !!verified;
        try {
          await save(current => {
            if (!current.patients.some(item => item.id === patient.id)) throw new Error('This page or record could not be found.');
            return { ...current, patients: current.patients.map(item => item.id === patient.id ? { ...item, confirmedTreatmentStartOn: date } : item) };
          });
        } catch (error) {
          focusNext.current = false;
          throw error;
        }
        setFeedback(t(date ? 'Treatment start date confirmed.' : 'Confirmation removed.'));
      }} />;
  }
  return <>
    <PageHeader title={t('Treatment start dates')} back="/planning" />
    <p>{t('Confirm the current treatment start date against the hospital record for each patient.')}</p>
    <span className="visually-hidden" role="status">{feedback}</span>
    <div ref={section} tabIndex={-1}>
      <Section title={t('Awaiting confirmation')} action={<Pill>{pending.length}</Pill>}>
        {pending.length ? <ul className="draft-date-list">{pending.map(row)}</ul>
          : <Empty>{t(patients.length ? 'All dates confirmed. The draft now uses 3 ranking factors.' : 'No active patients to rank.')}</Empty>}
      </Section>
    </div>
    {confirmed.length > 0 && <details className="draft-confirmed-dates">
      <summary>{t('Confirmed dates')} ({confirmed.length})</summary>
      <ul className="draft-date-list">{confirmed.map(row)}</ul>
    </details>}
  </>;
}
