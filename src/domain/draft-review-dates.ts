import type { Patient, Records } from './model';

export type DateReviewKind = 'treatment' | 'assignment';
export type ReviewedDates = Record<DateReviewKind, Partial<Record<string, string>>>;

export const emptyReviewedDates: ReviewedDates = { treatment: {}, assignment: {} };

export function confirmedReviewDates(records: Records): ReviewedDates {
  const treatment = Object.fromEntries(records.patients.map(patient => [patient.id, patient.confirmedTreatmentStartOn]));
  return { assignment: {}, treatment };
}

export function isReviewDate(value: unknown, today: string): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function assignmentDate(patient: Patient, dates: ReviewedDates, today: string) {
  const reviewed = dates.assignment[patient.id];
  return isReviewDate(reviewed, today) ? reviewed : patient.assignedOn;
}
