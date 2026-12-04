import { rankedDraftRoster } from './draft-plan';
import { confirmedReviewDates } from './draft-review-dates';
import { minutes } from './dates';
import type { Records, Slot } from './model';
import { getLocale } from '../i18n';

export function availablePatients(records: Records, now: Date) {
  const { groups } = rankedDraftRoster(records, {}, now, confirmedReviewDates(records), true);
  return [...groups.ready, ...groups.assigned].map(entry => ({
    patient: entry.patient, minutes: entry.duration,
    source: entry.usesDefaultDuration ? 'fallback' as const : 'saved' as const,
  }));
}

export function openingPatientChoices(records: Records, now: Date, opening: Slot) {
  const length = minutes(opening.end) - minutes(opening.start);
  const patients = availablePatients(records, now);
  return [...patients.filter(item => item.minutes <= length), ...patients.filter(item => item.minutes > length)];
}

export function summarizeOpenings(records: Records, now: Date) {
  const patients = availablePatients(records, now);
  const summary = (duration: number) => {
    const count = patients.filter(item => item.minutes <= duration).length;
    if (getLocale() === 'tr') return count ? `Süresi uyan ${count} hasta` : 'Süresi uyan hasta yok';
    return count ? `${count} ${count === 1 ? 'patient fits' : 'patients fit'} at the estimated duration` : 'No patients fit at their estimated duration';
  };
  return { shortestPatientMinutes: patients.reduce((shortest, patient) => Math.min(shortest, patient.minutes), Infinity), summary };
}
