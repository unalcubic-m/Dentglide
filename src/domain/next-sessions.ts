import { nextSessionSchema, type NextSession, type Patient, type Records, type Visit } from './model';
import { readyToBookPatients } from './workflows';

export const defaultNextSessionDuration = 90;
export const missingNextSessionsView = 'missing-next-session';
export const missingNextSessionsRoute = '/planning?view=' + missingNextSessionsView;

export function patientNextSession(records: Records, patient: Patient) {
  const latestVisit = records.appointments.filter((item): item is Visit =>
    item.kind === 'Visit' && item.patientId === patient.id && item.status === 'Completed')
    .sort((left, right) => right.date.localeCompare(left.date) || right.start.localeCompare(left.start)
      || right.end.localeCompare(left.end) || right.id.localeCompare(left.id))[0];
  return {
    visitId: latestVisit?.id,
    plan: latestVisit ? latestVisit.nextSession : patient.initialNextSession,
  };
}

export function nextSessionEstimate(records: Records, patient: Patient) {
  const { plan } = patientNextSession(records, patient);
  return plan ? { ...plan, source: 'saved' as const }
    : { durationMinutes: defaultNextSessionDuration, source: 'fallback' as const };
}

export function canEditNextSession(records: Records, patient: Patient, today: string) {
  if (patient.status !== 'Active') return false;
  if (!patientNextSession(records, patient).plan) return readyToBookPatients(records, today).some(item => item.id === patient.id);
  return !records.appointments.some(item => item.kind === 'Visit' && item.patientId === patient.id
    && item.status === 'Scheduled' && item.date >= today);
}

const samePlan = (left?: NextSession, right?: NextSession) =>
  left?.purpose === right?.purpose && left?.durationMinutes === right?.durationMinutes;

export function savePatientNextSession(records: Records, patientId: string, expected: ReturnType<typeof patientNextSession>,
  nextSession: NextSession, today: string): Records {
  const result = nextSessionSchema.safeParse(nextSession);
  if (!result.success) throw new Error('Enter a next session and a valid duration.');
  const patient = records.patients.find(item => item.id === patientId);
  if (!patient) throw new Error('This patient changed. Open the record again.');
  const current = patientNextSession(records, patient);
  if (current.visitId === expected.visitId && samePlan(current.plan, result.data)) return records;
  if (current.visitId !== expected.visitId || !samePlan(current.plan, expected.plan) || !canEditNextSession(records, patient, today)) {
    throw new Error('This patient changed. Open the record again.');
  }
  if (current.visitId) {
    return { ...records, appointments: records.appointments.map(item =>
      item.kind === 'Visit' && item.id === current.visitId ? { ...item, nextSession: result.data } : item) };
  }
  return { ...records, patients: records.patients.map(item => item.id === patientId ? { ...item, initialNextSession: result.data } : item) };
}
