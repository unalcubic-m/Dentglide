import { timeRangesOverlap } from '../../src/domain/availability';
import { computeBalancedDraft } from '../../src/domain/balanced-draft';
import { findBookingOptions } from '../../src/domain/booking-optimum';
import { gridBookingSlotsOnDate } from '../../src/domain/booking-time-grid';
import { addDays, localDate, minutes } from '../../src/domain/dates';
import { groupOrder, usesFillWindow, type CalendarPlan, type PlanEntry } from '../../src/domain/draft-plan';
import type { Records, Slot, TimeOff } from '../../src/domain/model';
import { appointmentSuggestionStart, availableDayRange, isSlotAvailable, slotOrder, suggestionLookaheadDays, type SlotSearch } from '../../src/domain/workflows';
import { demoDate, isCallDeclined, type Decline } from './merged-model';

const now = new Date(demoDate + 'T13:00:00');
const basePlans = new WeakMap<Records, CalendarPlan>();
type Impact = {
  earlierSameDay: number; laterSameDay: number; laterDate: number; unscheduled: number;
  delayed: number; laterDay: number;
};
export type CallOffer = Slot & { impact: Impact };
type Pinned = { patientId: string; slot: Slot };

function originalPlan(records: Records) {
  let plan = basePlans.get(records);
  if (!plan) {
    plan = computeBalancedDraft({ records, now, useDurationDefaults: true }).plan;
    basePlans.set(records, plan);
  }
  return plan;
}

// Only this patient's search sees their refusals. Existing booking tools can then find
// appropriately sized visits in the surviving fragments of each working window.
function searchCalendar(records: Records, declines: readonly Decline[], id: string, reservations: Iterable<Slot> = []) {
  const blocks: TimeOff[] = [];
  function block(date: string, hours: TimeOff['hours']) {
    blocks.push({ id: 'call-search-' + blocks.length, title: '', from: date, through: date, hours });
  }
  for (const row of declines) {
    if (row.patientId === id) block(row.date, row.start && row.end ? { start: row.start, end: row.end } : null);
  }
  for (const slot of reservations) block(slot.date, { start: slot.start, end: slot.end });
  return blocks.length ? { ...records, timeOff: [...records.timeOff, ...blocks] } : records;
}

function conflicts(slot: Slot, reserved: Iterable<Slot>) {
  for (const other of reserved) if (other.date === slot.date && timeRangesOverlap(slot, other)) return true;
  return false;
}

function repairSlots(records: Records, declines: readonly Decline[], plan: CalendarPlan, pinned?: Pinned, search: SlotSearch = { now }) {
  const reserved = new Map<string, Slot>();
  if (pinned) reserved.set(pinned.patientId, pinned.slot);
  const scheduled = plan.entries.filter(entry => entry.suggestion && entry.patient.id !== pinned?.patientId);
  // Preserve valid draft appointments. Refit displaced Aktif visits before reserving
  // Atanan drafts, which may use an opening released by the patient on the call.
  for (const status of ['Active', 'Assigned'] as const) {
    const displaced: PlanEntry[] = [];
    for (const entry of scheduled) {
      if (entry.patient.status !== status) continue;
      const slot = entry.suggestion!;
      if (isCallDeclined(declines, entry.patient.id, slot) || conflicts(slot, reserved.values())) displaced.push(entry);
      else reserved.set(entry.patient.id, slot);
    }
    for (const entry of displaced) {
      const from = entry.suggestion!.date;
      const through = usesFillWindow(entry.group) ? plan.fillThrough : addDays(from, suggestionLookaheadDays);
      const calendar = searchCalendar(records, declines, entry.patient.id, reserved.values());
      for (let day = from; day <= through; day = addDays(day, 1)) {
        const available = gridBookingSlotsOnDate(calendar, day, entry.duration, search);
        if (available.length) {
          reserved.set(entry.patient.id, available[0]);
          break;
        }
      }
    }
  }
  return reserved;
}

export function reviseCallDraft(records: Records, declines: readonly Decline[], plan: CalendarPlan, search: SlotSearch = { now }): CalendarPlan {
  if (!plan.entries.some(e => e.suggestion && isCallDeclined(declines, e.patient.id, e.suggestion))) return plan;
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

function simulate(records: Records, declines: readonly Decline[], plan: CalendarPlan, pin: Pinned, search: SlotSearch) {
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

export function callOfferImpact(records: Records, declines: readonly Decline[], patientId: string, slot: Slot,
  plan = originalPlan(records), search: SlotSearch = { now }): Impact {
  const baseline = reviseCallDraft(records, declines, plan, search);
  return simulate(records, declines, baseline, { patientId, slot }, search).impact;
}

type Score = (slot: Slot) => ReturnType<typeof simulate>;

function leastDisruptiveOffer(choices: Slot[], score: Score, preferred?: Slot): CallOffer {
  const scored = choices.map(slot => ({ slot, ...score(slot) }));
  const preference = (slot: Slot) => Number(slot.start === preferred?.start);
  scored.sort((a, b) => a.impact.laterDay - b.impact.laterDay || a.impact.delayed - b.impact.delayed ||
    a.changedActive - b.changedActive || preference(b.slot) - preference(a.slot) || slotOrder(a.slot, b.slot));
  return { ...scored[0].slot, impact: scored[0].impact };
}

export function nextCallOffer(records: Records, declines: readonly Decline[], patientId: string, fromDate: string,
  duration: number, plan = originalPlan(records), search: SlotSearch = { now }): CallOffer | undefined {
  if (!fromDate || duration < 1 || !patientId) return;
  const baseline = reviseCallDraft(records, declines, plan, search);
  const calendar = searchCalendar(records, declines, patientId);
  const from = fromDate < demoDate ? demoDate : fromDate;
  const horizon = addDays(from, suggestionLookaheadDays);
  for (let date = from; date <= horizon; date = addDays(date, 1)) {
    let choices = gridBookingSlotsOnDate(calendar, date, duration, search);
    if (!choices.length) continue;
    if (records.bookingAlgorithm === 'first' || records.bookingAlgorithm === 'optimum') {
      const ranked = findBookingOptions(calendar, duration, { ...search, from: date, through: date });
      const preferred = records.bookingAlgorithm === 'first' ? ranked.first : ranked.optimum;
      choices = [preferred ?? choices[0]];
    }
    return leastDisruptiveOffer(choices, slot => simulate(records, declines, baseline, { patientId, slot }, search));
  }
}

type ArrowRequest = {
  records: Records;
  declines: readonly Decline[];
  patientId: string;
  slot: Slot;
  duration: number;
  plan?: CalendarPlan;
  search?: SlotSearch;
  remembered?: ReadonlyMap<string, Slot>;
  range?: { from: string; through: string };
};

export type CallArrowDestinations = Partial<Record<'previousDay' | 'previousSlot' | 'nextSlot' | 'nextDay', CallOffer>>;

export function callArrowDestinations({ records, declines, patientId, slot, duration, plan, remembered, range,
  search = { now: appointmentSuggestionStart(now) } }: ArrowRequest): CallArrowDestinations {
  if (!patientId || !slot.date || !Number.isInteger(duration) || duration <= 0) return {};
  const calendar = searchCalendar(records, declines, patientId);
  const baseline = reviseCallDraft(records, declines, plan ?? originalPlan(records), search);
  const score = (choice: Slot) => simulate(records, declines, baseline, { patientId, slot: choice }, search);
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
