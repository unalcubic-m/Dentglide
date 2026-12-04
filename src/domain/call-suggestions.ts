import { slotForDuration, timeRangesOverlap } from './availability';
import { findBookingOptions } from './booking-optimum';
import { gridBookingSlotsOnDate } from './booking-time-grid';
import { addDays, localDate, minutes } from './dates';
import { groupOrder, usesFillWindow, type CalendarPlan, type PlanEntry } from './draft-plan';
import type { PatientDecline, Records, Slot } from './model';
import { availableDayRange, freeAppointmentWindows, isSlotAvailable, slotOrder, suggestionLookaheadDays, type SlotSearch } from './workflows';
import { isCallDeclined, patientSearchCalendar } from './patient-availability';

type Impact = {
  earlierSameDay: number; earlierDate?: number; laterSameDay: number; laterDate: number; unscheduled: number;
  delayed: number; laterDay: number;
};
export type CallOffer = Slot & { impact: Impact };
type Pinned = { patientId: string; slot: Slot };

function searchEnd(through: string, search: SlotSearch) {
  return search.availableThrough && search.availableThrough < through ? search.availableThrough : through;
}

function repairSlots(records: Records, declines: readonly PatientDecline[], plan: CalendarPlan, pinned: Pinned | undefined, search: SlotSearch) {
  const reserved = new Map<string, Slot>();
  const byDate = new Map<string, Slot[]>();
  function reserve(id: string, slot: Slot) {
    reserved.set(id, slot);
    const onDate = byDate.get(slot.date);
    if (onDate) onDate.push(slot);
    else byDate.set(slot.date, [slot]);
  }
  if (pinned) reserve(pinned.patientId, pinned.slot);
  const scheduled = plan.entries.filter(entry => entry.suggestion && entry.patient.id !== pinned?.patientId);
  // Preserve valid draft appointments. Refit displaced Aktif visits before reserving
  // Atanan drafts, which may use an opening released by the patient on the call.
  for (const status of ['Active', 'Assigned'] as const) {
    // Offers only report effects on other ready active patients. Later-priority
    // assigned placements cannot change those, so no need to simulate them.
    if (pinned && status === 'Assigned') break;
    const displaced: PlanEntry[] = [];
    for (const entry of scheduled) {
      if (entry.patient.status !== status) continue;
      const slot = entry.suggestion!;
      if (isCallDeclined(declines, entry.patient.id, slot) || byDate.get(slot.date)?.some(other => timeRangesOverlap(slot, other))) {
        displaced.push(entry);
      } else reserve(entry.patient.id, slot);
    }
    for (const entry of displaced) {
      const from = entry.suggestion!.date;
      const through = searchEnd(usesFillWindow(entry.group) ? plan.fillThrough : addDays(from, suggestionLookaheadDays), search);
      const calendar = patientSearchCalendar(records, declines, entry.patient.id);
      for (let day = from; day <= through; day = addDays(day, 1)) {
        const reservations = byDate.get(day);
        const remaining = reservations ? patientSearchCalendar(calendar, [], entry.patient.id, reservations) : calendar;
        const available = gridBookingSlotsOnDate(remaining, day, entry.duration, search);
        if (available.length) {
          reserve(entry.patient.id, available[0]);
          break;
        }
      }
    }
  }
  return reserved;
}

export function reviseCallDraft(records: Records, declines: readonly PatientDecline[], plan: CalendarPlan, search: SlotSearch): CalendarPlan {
  if (!declines.length || !plan.entries.some(e => e.suggestion && isCallDeclined(declines, e.patient.id, e.suggestion))) return plan;
  const slots = repairSlots(records, declines, plan, undefined, search);
  const refresh = (e: PlanEntry) => ({ ...e, suggestion: slots.get(e.patient.id) });
  const groups = { ...plan.groups };
  for (const group of groupOrder) groups[group] = plan.groups[group].map(refresh);
  const entries = groupOrder.flatMap(group => groups[group]);
  const dates = new Set(plan.appointments.map(a => a.date));
  if (plan.nextWorkingDay) dates.add(plan.nextWorkingDay);
  for (const slot of slots.values()) dates.add(slot.date);
  return { ...plan, entries, groups, dates: [...dates].sort() };
}

function simulate(records: Records, declines: readonly PatientDecline[], plan: CalendarPlan, pin: Pinned, search: SlotSearch) {
  const impact: Impact = { earlierSameDay: 0, laterSameDay: 0, laterDate: 0, unscheduled: 0, delayed: 0, laterDay: 0 };
  // All eligible active drafts are reserved before any displaced patient is refitted.
  if (!plan.groups.ready.some(entry => entry.patient.id !== pin.patientId && entry.suggestion?.date === pin.slot.date
    && timeRangesOverlap(entry.suggestion, pin.slot))) return { impact, changedActive: 0 };
  const slots = repairSlots(records, declines, plan, pin, search);
  for (const { patient, suggestion } of plan.groups.ready) {
    if (patient.id === pin.patientId || !suggestion) continue;
    const after = slots.get(patient.id);
    if (!after) impact.unscheduled++;
    else if (after.date > suggestion.date) impact.laterDate++;
    else if (after.start > suggestion.start) impact.laterSameDay++;
    else if (after.start < suggestion.start) impact.earlierSameDay++;
  }
  // A draft with no replacement must still trigger the existing later-day offer guard.
  impact.laterDay = impact.laterDate + impact.unscheduled;
  impact.delayed = impact.laterDay + impact.laterSameDay;
  return { impact, changedActive: impact.delayed + impact.earlierSameDay };
}

type Score = (slot: Slot) => ReturnType<typeof simulate>;

function compareImpact(a: Impact, b: Impact) {
  return a.laterDay - b.laterDay || a.delayed - b.delayed || a.earlierSameDay - b.earlierSameDay;
}

function leastDisruptiveOffer(choices: Slot[], score: Score, preferred?: Slot): CallOffer {
  // Zero displacement is the best possible result. Check the planner's preferred
  // time first and the remaining choices chronologically, so ties stay stable.
  const ordered = [...choices].sort((a, b) => Number(b.start === preferred?.start) - Number(a.start === preferred?.start) || slotOrder(a, b));
  let best: CallOffer | undefined;
  for (const slot of ordered) {
    const { impact, changedActive } = score(slot);
    if (!changedActive) return { ...slot, impact };
    if (!best || compareImpact(impact, best.impact) < 0) best = { ...slot, impact };
  }
  return best!;
}

export function callSlotsOnDate(records: Records, declines: readonly PatientDecline[], patientId: string, date: string,
  duration: number, search: SlotSearch, opening?: Slot): Slot[] {
  if (!date || !patientId || !Number.isInteger(duration) || duration <= 0) return [];
  const calendar = patientSearchCalendar(records, declines, patientId);
  const choices = gridBookingSlotsOnDate(calendar, date, duration, search);
  if (opening && opening.date === date) {
    // A manually selected window may cut across the generated grid. Anchor a
    // candidate in each surviving part, including after calendar events or refusals.
    for (const free of freeAppointmentWindows(calendar, date, search)) {
      const start = free.start > opening.start ? free.start : opening.start;
      const slot = slotForDuration(date, start, duration);
      if (slot.end && slot.end <= free.end && slot.end <= opening.end && !choices.some(other => other.start === start)) choices.push(slot);
    }
  }
  const inside = (slot: Slot) => Number(!!opening && slot.date === opening.date && slot.start >= opening.start && slot.end <= opening.end);
  return choices.sort((a, b) => inside(b) - inside(a) || slotOrder(a, b));
}

export function nextCallOffer(records: Records, declines: readonly PatientDecline[], patientId: string, fromDate: string,
  duration: number, plan: CalendarPlan, search: SlotSearch, through?: string): CallOffer | undefined {
  if (!fromDate || duration < 1 || !patientId) return;
  const calendar = patientSearchCalendar(records, declines, patientId);
  const today = localDate(search.now);
  const from = fromDate < today ? today : fromDate;
  const end = addDays(from, suggestionLookaheadDays);
  const horizon = searchEnd(through && through < end ? through : end, search);
  for (let date = from; date <= horizon; date = addDays(date, 1)) {
    const choices = gridBookingSlotsOnDate(calendar, date, duration, search);
    if (!choices.length) continue;
    let preferred: Slot | undefined;
    if (records.bookingAlgorithm === 'first' || records.bookingAlgorithm === 'optimum') {
      const ranked = findBookingOptions(calendar, duration, { ...search, from: date, through: date });
      preferred = ranked[records.bookingAlgorithm];
      if (preferred && !choices.some(choice => choice.start === preferred?.start)) choices.push(preferred);
    }
    return leastDisruptiveOffer(choices, slot => simulate(records, declines, plan, { patientId, slot }, search), preferred);
  }
}

type ArrowRequest = {
  records: Records;
  declines: readonly PatientDecline[];
  patientId: string;
  slot: Slot;
  duration: number;
  plan: CalendarPlan;
  search: SlotSearch;
  remembered?: ReadonlyMap<string, Slot>;
  range?: { from: string; through: string };
};

export type CallArrowDestinations = Partial<Record<'previousDay' | 'previousSlot' | 'nextSlot' | 'nextDay', CallOffer>>;

export function callArrowDestinations({ records, declines, patientId, slot, duration, plan, remembered, range,
  search }: ArrowRequest): CallArrowDestinations {
  if (!patientId || !slot.date || !Number.isInteger(duration) || duration <= 0) return {};
  const calendar = patientSearchCalendar(records, declines, patientId);
  const score = (choice: Slot) => simulate(records, declines, plan, { patientId, slot: choice }, search);
  const offer = (choice?: Slot) => choice && { ...choice, impact: score(choice).impact };
  const slotsOn = (date: string) => gridBookingSlotsOnDate(calendar, date, duration, search);

  function neighborDay(direction: -1 | 1) {
    const days = availableDayRange(slot.date, direction, localDate(search.now));
    if (!days) return;
    const first = range && range.from > days.from ? range.from : days.from;
    const last = range && range.through < days.through ? range.through : days.through;
    for (let date = direction === 1 ? first : last; date >= first && date <= last; date = addDays(date, direction)) {
      const previous = remembered?.get(date);
      if (previous?.date === date && minutes(previous.end) - minutes(previous.start) === duration &&
        isSlotAvailable(calendar, previous, search)) return offer(previous);
      const choices = slotsOn(date);
      if (!choices.length) continue;
      let preferred: Slot | undefined;
      if (records.bookingAlgorithm === 'first' || records.bookingAlgorithm === 'optimum') {
        const ranked = findBookingOptions(calendar, duration, { ...search, from: date, through: date });
        preferred = ranked[records.bookingAlgorithm];
        if (preferred && !choices.some(choice => choice.start === preferred?.start)) choices.push(preferred);
      }
      return leastDisruptiveOffer(choices, score, preferred);
    }
  }

  const onCurrentDay = !range || (slot.date >= range.from && slot.date <= range.through);
  const choices = onCurrentDay && slot.start && slot.end ? slotsOn(slot.date) : [];
  return {
    previousDay: neighborDay(-1),
    previousSlot: offer(choices.filter(choice => choice.end <= slot.start).at(-1)),
    nextSlot: offer(choices.find(choice => choice.start >= slot.end)),
    nextDay: neighborDay(1),
  };
}
