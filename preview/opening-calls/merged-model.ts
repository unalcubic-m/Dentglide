import { nextClinicDates, slotForDuration, timeRangesOverlap } from '../../src/domain/availability';
import { availabilityAlertDates } from '../../src/domain/availability-settings';
import { gridBookingSlotsOnDate } from '../../src/domain/booking-time-grid';
import { minutes } from '../../src/domain/dates';
import { localTimestamp } from '../../src/domain/device-calendar';
import { rankedDraftRoster } from '../../src/domain/draft-plan';
import { confirmedReviewDates } from '../../src/domain/draft-review-dates';
import type { Patient, Records, Slot } from '../../src/domain/model';
import { freeAppointmentWindows, isSlotAvailable, slotOrder } from '../../src/domain/workflows';
import { date as demoDate } from './scenario';

export { demoDate };
export type WindowSlot = Slot;
export type Decline = { patientId: string; date: string; start?: string; end?: string };
export type OfferDecline = Decline;
export type Candidate = { patient: Patient; minutes: number };
export type Offer = Slot & { impact: { delayed: number; laterDay: number } };
type DraftVisit = Slot & { patientId: string };

const now = new Date(localTimestamp(demoDate, '13:00'));

function roster(records: Records): Candidate[] {
  const { groups } = rankedDraftRoster(records, {}, now, confirmedReviewDates(records), true);
  return [...groups.ready, ...groups.assigned].map(row => ({ patient: row.patient, minutes: row.duration }));
}

export function containsSlot(window: Slot, slot: Slot) {
  return window.date === slot.date && window.start <= slot.start && slot.end <= window.end;
}

export function isCallDeclined(declines: readonly Decline[], id: string, slot: Slot) {
  return declines.some(row => row.patientId === id && row.date === slot.date &&
    (!row.start || !row.end || timeRangesOverlap({ start: row.start, end: row.end }, slot)));
}

export function recordDecline(declines: readonly Decline[], patientId: string, slot: Slot, wholeDay: boolean): Decline[] {
  const matching = declines.filter(row => row.patientId === patientId && row.date === slot.date);
  if (matching.some(row => !row.start || (!wholeDay && row.start === slot.start && row.end === slot.end))) return [...declines];
  return [...declines, wholeDay ? { patientId, date: slot.date } : { patientId, date: slot.date, start: slot.start, end: slot.end }];
}

export function dayWindows(records: Records, date: string) {
  return freeAppointmentWindows(records, date, { now });
}

export function listWindows(records: Records): Slot[] {
  const threshold = Math.min(60, ...roster(records).map(row => row.minutes));
  return [demoDate, ...availabilityAlertDates(records, demoDate)].flatMap(date =>
    dayWindows(records, date).filter(window => window.duration >= threshold));
}

export function dayCandidates(records: Records, declines: readonly Decline[], date: string): Candidate[] {
  return roster(records).filter(({ patient }) => !declines.some(row =>
    row.patientId === patient.id && row.date === date && !row.start));
}

function offerSlots(records: Records, candidate: Candidate, window: Slot, declines: readonly Decline[]) {
  const slots = gridBookingSlotsOnDate(records, window.date, candidate.minutes, { now });
  // A user can select a smaller range within the calendar. Include its exact start when it fits.
  const first = slotForDuration(window.date, window.start, candidate.minutes);
  if (first.end && containsSlot(window, first) && !slots.some(slot => slot.start === first.start) &&
      isSlotAvailable(records, first, { now })) slots.push(first);
  return slots.filter(slot => !isCallDeclined(declines, candidate.patient.id, slot));
}

export function windowCandidates(records: Records, declines: readonly Decline[], window: Slot) {
  return dayCandidates(records, declines, window.date).filter(candidate =>
    offerSlots(records, candidate, window, declines).some(slot => containsSlot(window, slot)));
}

export function canBookOffer(records: Records, declines: readonly Decline[], patientId: string, slot: Slot) {
  const candidate = roster(records).find(row => row.patient.id === patientId);
  return !!candidate && slot.date >= demoDate && minutes(slot.end) - minutes(slot.start) === candidate.minutes &&
    !isCallDeclined(declines, patientId, slot) && isSlotAvailable(records, slot, { now });
}

function draftWindows(records: Records, through: string): Slot[] {
  const alertDates = availabilityAlertDates(records, demoDate);
  const last = alertDates.at(-1) ?? demoDate;
  const dates = new Set([demoDate, ...alertDates, through, ...nextClinicDates(records, last > through ? last : through)]);
  return [...dates].sort().flatMap(date => dayWindows(records, date));
}

// Keep appointments fixed and place each draft visit in its first uninterrupted eligible interval.
function makeDraft(candidates: Candidate[], windows: Slot[], declines: readonly Decline[], fixed?: DraftVisit): DraftVisit[] {
  const visits: DraftVisit[] = fixed ? [fixed] : [];
  for (const { patient, minutes: duration } of candidates) {
    if (fixed?.patientId === patient.id) continue;
    const unavailable = declines.filter(row => row.patientId === patient.id);
    for (const window of windows) {
      const dayDeclines = unavailable.filter(row => row.date === window.date);
      if (dayDeclines.some(row => !row.start)) continue;
      const occupied = [
        ...visits.filter(row => row.date === window.date),
        ...dayDeclines.flatMap(row => row.start && row.end ? [{ start: row.start, end: row.end }] : []),
      ].sort((a, b) => a.start.localeCompare(b.start));
      let slot = slotForDuration(window.date, window.start, duration);
      for (const block of occupied) {
        if (slot.end && timeRangesOverlap(block, slot)) slot = slotForDuration(window.date, block.end, duration);
      }
      if (slot.end && containsSlot(window, slot)) {
        visits.push({ ...slot, patientId: patient.id });
        break;
      }
    }
  }
  return visits.sort(slotOrder);
}

export function previewDraft(records: Records, declines: readonly Decline[]) {
  return makeDraft(roster(records), draftWindows(records, demoDate), declines);
}

export function patientOffers(records: Records, declines: readonly Decline[], patientId: string, window: Slot): Offer[] {
  const candidates = roster(records);
  const candidate = candidates.find(row => row.patient.id === patientId);
  if (!candidate) return [];
  const windows = draftWindows(records, window.date);
  const activeIds = new Set(candidates.filter(row => row.patient.status === 'Active' && row.patient.id !== patientId)
    .map(row => row.patient.id));
  const baseline = makeDraft(candidates, windows, declines).filter(row => activeIds.has(row.patientId));
  const offers = offerSlots(records, candidate, window, declines).map(slot => {
    const adjusted = makeDraft(candidates, windows, declines, { ...slot, patientId });
    const impact = { delayed: 0, laterDay: 0 };
    for (const before of baseline) {
      const after = adjusted.find(row => row.patientId === before.patientId);
      if (!after || slotOrder(after, before) > 0) impact.delayed++;
      if (!after || after.date > before.date) impact.laterDay++;
    }
    return { ...slot, impact };
  });
  return offers.sort((a, b) => Number(containsSlot(window, b)) - Number(containsSlot(window, a)) ||
    a.impact.laterDay - b.impact.laterDay || a.impact.delayed - b.impact.delayed || slotOrder(a, b));
}
