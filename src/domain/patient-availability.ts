import { timeRangesOverlap } from './availability';
import type { PatientDecline, Records, Slot, TimeOff } from './model';

export type { PatientDecline } from './model';

export function isCallDeclined(declines: readonly PatientDecline[], patientId: string, slot: Slot) {
  return declines.some(row => row.patientId === patientId && row.date === slot.date &&
    (!row.start || !row.end || timeRangesOverlap({ start: row.start, end: row.end }, slot)));
}

export function sameDecline(a: PatientDecline, b: PatientDecline) {
  return a.patientId === b.patientId && a.date === b.date && a.start === b.start && a.end === b.end;
}

export function recordPatientDecline(records: Records, decline: PatientDecline): Records {
  if (!records.patients.some(patient => patient.id === decline.patientId)) throw new Error('This patient is already unavailable.');
  if (records.patientDeclines.some(row => sameDecline(row, decline) ||
      (row.patientId === decline.patientId && row.date === decline.date && !row.start))) return records;
  // Preserve the earlier interval responses when a patient subsequently declines the whole day.
  return { ...records, patientDeclines: [...records.patientDeclines, decline] };
}

export function undoPatientDecline(records: Records, decline: PatientDecline): Records {
  return { ...records, patientDeclines: records.patientDeclines.filter(row => !sameDecline(row, decline)) };
}

// Reuse the ordinary booking search's time subtraction. These transient intervals are
// never written as clinic closures and cannot block a different patient's appointment.
export function patientSearchCalendar(records: Records, declines: readonly PatientDecline[], patientId: string,
  reservations: Iterable<Slot> = []): Records {
  const blocks: TimeOff[] = [];
  function block(date: string, hours: TimeOff['hours']) {
    blocks.push({ id: 'availability-search-' + blocks.length, title: '', from: date, through: date, hours });
  }
  for (const row of declines) {
    if (row.patientId === patientId) block(row.date, row.start && row.end ? { start: row.start, end: row.end } : null);
  }
  for (const slot of reservations) block(slot.date, { start: slot.start, end: slot.end });
  return blocks.length ? { ...records, timeOff: [...records.timeOff, ...blocks] } : records;
}
