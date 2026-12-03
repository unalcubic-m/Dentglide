import { nextSessionSchema, upsert, type NextSession, type Patient, type Visit } from '../../src/domain/model';
import { readyToBookPatients, slotOrder } from '../../src/domain/workflows';
import { getLocale } from '../../src/i18n';
import type { PreviewRecords } from './records';

type PatientSession = { patient: Patient; completed?: Visit; nextSession?: NextSession };

function savedSessions(records: PreviewRecords) {
  const sessions = new Map<string, Omit<PatientSession, 'patient'>>();
  for (const { patientId, purpose, durationMinutes } of records.initialNextSessions ?? []) {
    sessions.set(patientId, { nextSession: { purpose, durationMinutes } });
  }
  for (const visit of records.appointments) {
    if (visit.kind !== 'Visit' || visit.status !== 'Completed') continue;
    const previous = sessions.get(visit.patientId)?.completed;
    if (!previous || (slotOrder(visit, previous) || visit.end.localeCompare(previous.end) || visit.id.localeCompare(previous.id)) > 0) {
      // A completed visit starts a new step, including when its session form was skipped.
      sessions.set(visit.patientId, { completed: visit, nextSession: visit.nextSession });
    }
  }
  return sessions;
}

export function nextSessionEstimate(records: PreviewRecords, patientId: string) {
  const saved = savedSessions(records).get(patientId)?.nextSession;
  return saved ? { ...saved, source: 'saved' as const } : { durationMinutes: 90, purpose: undefined, source: 'fallback' as const };
}

function eligibleSessions(records: PreviewRecords, today: string, readyOnly: boolean): PatientSession[] {
  const booked = new Set(records.appointments.flatMap(visit => visit.kind === 'Visit' && visit.status === 'Scheduled'
    && visit.date >= today ? [visit.patientId] : []));
  const candidates = readyOnly ? readyToBookPatients(records, today)
    : records.patients.filter(patient => patient.status === 'Active' && !booked.has(patient.id));
  const sessions = savedSessions(records);
  return candidates.map(patient => ({ patient, ...sessions.get(patient.id) }));
}

export function patientSession(records: PreviewRecords, patientId: string, today: string, readyOnly: boolean) {
  return eligibleSessions(records, today, readyOnly).find(({ patient }) => patient.id === patientId);
}

export function missingSessions(records: PreviewRecords, today: string, readyOnly: boolean) {
  return eligibleSessions(records, today, readyOnly).filter(row => !row.nextSession)
    .sort((a, b) => a.patient.name.localeCompare(b.patient.name, getLocale()) || a.patient.id.localeCompare(b.patient.id));
}

function sameSession(a?: NextSession, b?: NextSession) {
  return a?.purpose === b?.purpose && a?.durationMinutes === b?.durationMinutes;
}

export function savePatientSession(records: PreviewRecords, expected: PatientSession, input: NextSession, today: string, readyOnly: boolean): PreviewRecords {
  const parsed = nextSessionSchema.safeParse(input);
  if (!parsed.success) throw new Error('Enter a next session and a valid duration.');
  const id = expected.patient.id;
  const current = patientSession(records, id, today, readyOnly);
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
