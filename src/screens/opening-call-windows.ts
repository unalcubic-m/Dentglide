import { minutes } from '../domain/dates';
import type { Slot } from '../domain/model';
import type { PatientDecline } from '../domain/patient-availability';

export function fitsOpening(window: Slot, duration: number, declines: readonly PatientDecline[]) {
  if (minutes(window.end) - minutes(window.start) < duration) return false;
  const day = declines.filter(row => row.date === window.date);
  if (day.some(row => !row.start || !row.end)) return false;
  let cursor = window.start;
  const occupied = day.filter(row => row.start! < window.end && row.end! > window.start)
    .sort((a, b) => a.start!.localeCompare(b.start!));
  for (const row of occupied) {
    if (minutes(row.start!) - minutes(cursor) >= duration) return true;
    if (row.end! > cursor) cursor = row.end!;
  }
  return minutes(window.end) - minutes(cursor) >= duration;
}

export function declinesByPatient(declines: readonly PatientDecline[]) {
  const byPatient = new Map<string, PatientDecline[]>();
  for (const row of declines) {
    const rows = byPatient.get(row.patientId);
    if (rows) rows.push(row);
    else byPatient.set(row.patientId, [row]);
  }
  return byPatient;
}
