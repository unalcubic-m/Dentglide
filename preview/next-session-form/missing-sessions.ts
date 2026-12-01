import { nextSessionSchema, upsert, type NextSession, type Patient, type Visit } from '../../src/domain/model';
import { slotOrder } from '../../src/domain/workflows';
import { getLocale } from '../../src/i18n';
import type { PreviewRecords } from './records';

type PatientSession = { patient: Patient; completed?: Visit; nextSession?: NextSession };

function eligibleSessions(records: PreviewRecords, today: string): PatientSession[] {
  const booked = new Set<string>();
  const completed = new Map<string, Visit>();
  for (const visit of records.appointments) {
    if (visit.kind !== 'Visit') continue;
    if (visit.status === 'Scheduled' && visit.date >= today) booked.add(visit.patientId);
    if (visit.status !== 'Completed') continue;
    const previous = completed.get(visit.patientId);
    if (!previous || (slotOrder(visit, previous) || visit.end.localeCompare(previous.end) || visit.id.localeCompare(previous.id)) > 0) {
      completed.set(visit.patientId, visit);
    }
  }

  const initial = new Map(records.initialNextSessions?.map(({ patientId, purpose, durationMinutes }) => [patientId, { purpose, durationMinutes }]));
  const sessions: PatientSession[] = [];
  for (const patient of records.patients) {
    if (patient.status !== 'Active' || booked.has(patient.id)) continue;
    const last = completed.get(patient.id);
    // A completed visit starts a new step, including when the clinician skipped its form.
    sessions.push({ patient, completed: last, nextSession: last ? last.nextSession : initial.get(patient.id) });
  }
  return sessions;
}

export function patientSession(records: PreviewRecords, patientId: string, today: string) {
  return eligibleSessions(records, today).find(({ patient }) => patient.id === patientId);
}

export function missingSessions(records: PreviewRecords, today: string) {
  return eligibleSessions(records, today).filter(row => !row.nextSession)
    .sort((a, b) => a.patient.name.localeCompare(b.patient.name, getLocale()) || a.patient.id.localeCompare(b.patient.id));
}

function sameSession(a?: NextSession, b?: NextSession) {
  return a?.purpose === b?.purpose && a?.durationMinutes === b?.durationMinutes;
}

export function savePatientSession(records: PreviewRecords, expected: PatientSession, input: NextSession, today: string): PreviewRecords {
  const parsed = nextSessionSchema.safeParse(input);
  if (!parsed.success) throw new Error('Enter a next session and a valid duration.');
  const id = expected.patient.id;
  const current = patientSession(records, id, today);
  if (!current || current.completed?.id !== expected.completed?.id
    || (!sameSession(current.nextSession, expected.nextSession) && !sameSession(current.nextSession, parsed.data))) {
    throw new Error('This appointment changed. Open it again and try again.');
  }
  if (sameSession(current.nextSession, parsed.data)) return records;
  if (current.completed) {
    return { ...records, appointments: upsert(records.appointments, { ...current.completed, nextSession: parsed.data }) };
  }
  const other = (records.initialNextSessions ?? []).filter(row => row.patientId !== id);
  return { ...records, initialNextSessions: [...other, { patientId: id, ...parsed.data }] };
}
