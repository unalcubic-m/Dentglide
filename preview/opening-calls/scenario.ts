import { clockTime, minutes } from '../../src/domain/dates';

export type Patient = { id: string; name: string; status: 'Aktif' | 'Atanan'; visit: string };
type Booking = { patientId: string; time: string };
type Decline = { patientId: string; time: string | null };
export type ScenarioState = { declines: Decline[]; bookings: Booking[]; extraOpening: boolean };
export type DraftEntry = Booking & { date: string };
export type Impact = { delayed: number; laterDay: number };

export const date = '2026-12-04';
export const dayLabel = '4 Aralık Cuma';
export const nextWorkingDate = '2026-12-07';
export const nextWorkingDayLabel = '7 Aralık Pazartesi';
export const origin = '14:00';
export const newOpening = '16:30';
export const initialPatientId = 'deniz';
// Ready patients are in priority order. Assigned patients follow in assignment order.
export const patients: Patient[] = [
  { id: 'lara', name: 'Lara Aksu', status: 'Aktif', visit: 'Kron provası' },
  { id: 'ege', name: 'Ege Işık', status: 'Aktif', visit: 'Protez kontrolü' },
  { id: 'asli', name: 'Aslı Ilgaz', status: 'Aktif', visit: 'Ölçü kontrolü' },
  { id: initialPatientId, name: 'Deniz Aral', status: 'Atanan', visit: 'İlk muayene' },
  { id: 'sarp', name: 'Sarp Tuna', status: 'Atanan', visit: 'İlk muayene' },
];
export const initialState: ScenarioState = { declines: [], bookings: [], extraOpening: false };
const fridayTimes = [origin, '15:30', '16:00'];

export function endTime(time: string) {
  return clockTime(minutes(time) + 30);
}

export function availableTimes(state: ScenarioState) {
  const times = state.extraOpening ? [...fridayTimes, newOpening] : fridayTimes;
  return times.filter(time => !state.bookings.some(booking => booking.time === time));
}

function alreadyBooked(state: ScenarioState, patientId: string) {
  return state.bookings.some(booking => booking.patientId === patientId);
}

export function patientStatus(state: ScenarioState, patientId: string) {
  return alreadyBooked(state, patientId) ? 'Aktif' : patients.find(patient => patient.id === patientId)?.status;
}

// All offers in this fixed-date scenario are separate, non-overlapping 30-minute intervals.
function declined(state: ScenarioState, patientId: string, time: string | null) {
  return state.declines.some(row => row.patientId === patientId && (row.time === null || row.time === time));
}

export function eligiblePatients(state: ScenarioState, time: string) {
  if (!availableTimes(state).includes(time)) return [];
  return patients.filter(patient => !alreadyBooked(state, patient.id) && !declined(state, patient.id, time));
}

export function decline(state: ScenarioState, patientId: string, time: string | null): ScenarioState {
  if (alreadyBooked(state, patientId) || declined(state, patientId, time)) return state;
  return { ...state, declines: [...state.declines, { patientId, time }] };
}

export function book(state: ScenarioState, patientId: string, time: string): ScenarioState {
  if (!eligiblePatients(state, time).some(patient => patient.id === patientId)) return state;
  return { ...state, bookings: [...state.bookings, { patientId, time }] };
}

export function draft(state: ScenarioState): DraftEntry[] {
  const remaining = availableTimes(state);
  const entries: DraftEntry[] = state.bookings.map(row => ({ ...row, date }));
  let mondayStart = minutes('09:00');
  for (const patient of patients) {
    if (alreadyBooked(state, patient.id)) continue;
    const index = remaining.findIndex(time => !declined(state, patient.id, time));
    if (index >= 0) {
      const [time] = remaining.splice(index, 1);
      entries.push({ patientId: patient.id, date, time });
    } else {
      entries.push({ patientId: patient.id, date: nextWorkingDate, time: clockTime(mondayStart) });
      mondayStart += 30;
    }
  }
  return entries.sort((left, right) => left.date.localeCompare(right.date) || left.time.localeCompare(right.time));
}

function activeDelay(baseline: DraftEntry[], bookedDraft: DraftEntry[], offeredPatientId: string): Impact {
  const impact = { delayed: 0, laterDay: 0 };
  for (const patient of patients) {
    if (patient.id === offeredPatientId || patient.status !== 'Aktif') continue;
    const before = baseline.find(entry => entry.patientId === patient.id)!;
    const after = bookedDraft.find(entry => entry.patientId === patient.id)!;
    if (after.date > before.date) {
      impact.laterDay++;
      impact.delayed++;
    } else if (after.date === before.date && after.time > before.time) {
      impact.delayed++;
    }
  }
  return impact;
}

export function offerImpact(state: ScenarioState, patientId: string, time: string): Impact | undefined {
  const booked = book(state, patientId, time);
  if (booked === state) return undefined;
  const declinedOffer = decline(state, patientId, time);
  return activeDelay(draft(declinedOffer), draft(booked), patientId);
}

export function alternatives(state: ScenarioState, patientId: string, offeredTime: string) {
  const afterDecline = decline(state, patientId, offeredTime);
  const baseline = draft(afterDecline);
  const choices: { time: string; impact: Impact }[] = [];
  for (const time of availableTimes(afterDecline)) {
    const booked = book(afterDecline, patientId, time);
    if (booked === afterDecline) continue;
    const impact = activeDelay(baseline, draft(booked), patientId);
    choices.push({ time, impact });
  }
  return choices.sort((left, right) => left.impact.laterDay - right.impact.laterDay
    || left.impact.delayed - right.impact.delayed || left.time.localeCompare(right.time));
}
