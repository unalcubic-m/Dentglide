import { getBookingDurations } from './booking-durations';
import { fallbackBookingDuration, nextSessionSchema, type NextSession, type Patient, type Records, type Visit } from './model';
import { assignedPatients } from './patient-management';
import { bookingBlockers, readyToBookPatients, sameNextSession } from './workflows';

export const defaultNextSessionDuration = fallbackBookingDuration;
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

export type SessionBlocker = ReturnType<typeof bookingBlockers>[number];

export function missingSessionWaits(records: Records, today: string) {
  const blockers = new Map<string, SessionBlocker[]>();
  for (const hold of bookingBlockers(records)) {
    if (hold.patientId === null) continue;
    const existing = blockers.get(hold.patientId);
    if (existing) existing.push(hold);
    else blockers.set(hold.patientId, [hold]);
  }
  const booked = new Set(records.appointments.filter(visit => visit.kind === 'Visit'
    && visit.status === 'Scheduled' && visit.date >= today).map(visit => visit.patientId));
  const waiting: Patient[] = [];
  const assigned: Patient[] = [];
  const replies: Patient[] = [];
  const blockedActive = records.patients.filter(patient => patient.status === 'Active' && blockers.has(patient.id));
  for (const patient of [...blockedActive, ...assignedPatients(records)]) {
    if (booked.has(patient.id) || patientNextSession(records, patient).plan) continue;
    if (blockers.get(patient.id)?.some(hold => hold.type === 'Patient reply')) replies.push(patient);
    else if (patient.status === 'Assigned') assigned.push(patient);
    else waiting.push(patient);
  }
  return { waiting, assigned, replies, blockers };
}

export function patientDefaultMinutes(records: Records, patient: Patient) {
  const { defaultMinutes, firstVisitMinutes } = getBookingDurations(records);
  if (patient.status !== 'Assigned' || firstVisitMinutes === undefined) return defaultMinutes;
  const hasVisit = records.appointments.some(visit => visit.kind === 'Visit' && visit.patientId === patient.id && visit.status === 'Completed')
    || records.notes.some(note => note.patientId === patient.id && note.type === 'Clinical visit');
  return hasVisit ? defaultMinutes : firstVisitMinutes;
}

export function nextSessionEstimate(records: Records, patient: Patient, useDurationDefaults = false) {
  const { plan } = patientNextSession(records, patient);
  if (plan && !(useDurationDefaults && plan.usesDefault)) return { ...plan, source: 'saved' as const };
  return {
    ...plan,
    durationMinutes: useDurationDefaults ? patientDefaultMinutes(records, patient) : defaultNextSessionDuration,
    source: 'fallback' as const,
  };
}

export function canEditNextSession(records: Records, patient: Patient, today: string, editProfileStep = false) {
  if (editProfileStep) return patient.status === 'Active' || patient.status === 'Assigned';
  if (patient.status !== 'Active') return false;
  if (!patientNextSession(records, patient).plan) return readyToBookPatients(records, today).some(item => item.id === patient.id);
  return !records.appointments.some(item => item.kind === 'Visit' && item.patientId === patient.id
    && item.status === 'Scheduled' && item.date >= today);
}

export function savePatientNextSession(records: Records, patientId: string, expected: ReturnType<typeof patientNextSession>,
  nextSession: NextSession, today: string, editProfileStep = false): Records {
  const result = nextSessionSchema.safeParse(nextSession);
  if (!result.success) throw new Error('Enter a next session and a valid duration.');
  const patient = records.patients.find(item => item.id === patientId);
  if (!patient) throw new Error('This patient changed. Open the record again.');
  const current = patientNextSession(records, patient);
  if (current.visitId === expected.visitId && sameNextSession(current.plan, result.data)) return records;
  if (current.visitId !== expected.visitId || !sameNextSession(current.plan, expected.plan) || !canEditNextSession(records, patient, today, editProfileStep)) {
    throw new Error('This patient changed. Open the record again.');
  }
  if (current.visitId) {
    return { ...records, appointments: records.appointments.map(item =>
      item.kind === 'Visit' && item.id === current.visitId ? { ...item, nextSession: result.data } : item) };
  }
  return { ...records, patients: records.patients.map(item => item.id === patientId ? { ...item, initialNextSession: result.data } : item) };
}
