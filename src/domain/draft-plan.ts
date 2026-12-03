import { assignedPatients } from './patient-management';
import { nextClinicDates } from './availability';
import { addDays, clockTime, daysBetween, localDate, minutes, parseDate } from './dates';
import type { DeviceCalendarEvent } from './device-calendar';
import { returnedLabPatients } from './lab-returns';
import { maxAppointmentDuration, type Patient, type Records, type Slot } from './model';
import { nextSessionEstimate } from './next-sessions';
import { occupiesSchedule } from './schedule-conflicts';
import { bookingBlockers, freeAppointmentWindows, outstandingVisits, readyToBookPatients, upcomingVisits } from './workflows';
import { assignmentDate, emptyReviewedDates, isReviewDate, type ReviewedDates } from './draft-review-dates';

export type Estimate = { minutes?: number };
export type Estimates = Partial<Record<string, Estimate>>;
export const groupOrder = ['ready', 'lab', 'task', 'other', 'assigned', 'assigned-blocked', 'reply'] as const;
export type Group = typeof groupOrder[number];
export const activeRankingGroups: readonly Group[] = ['ready', 'lab', 'task', 'other'];
type Hold = { title: string; type: 'lab' | 'task' | 'other' | 'reply'; waitingDays?: number };

export type PlanEntry = {
  patient: Patient;
  group: Group;
  duration: number;
  usesDefaultDuration: boolean;
  holds: Hold[];
  purpose?: string;
  lastAppointmentOn?: string;
  suggestion?: Slot;
  protectsCapacity?: true;
};

export function usesFillWindow(group: Group) {
  return group === 'other' || group === 'assigned' || group === 'assigned-blocked';
}

export function planReferenceDate({ lastAppointmentOn, patient }: PlanEntry) {
  return lastAppointmentOn ?? patient.assignedOn ?? patient.createdOn;
}

type Opening = ReturnType<typeof freeAppointmentWindows>[number];
const fillWindowDays = 14;
const lastCalendarDate = '9999-12-31';
const urgencyPoints: Record<Patient['priority'], number> = { Normal: 0, Urgent: 7, 'Extra urgent': 14 };
const nextDate = (day: string) => day < lastCalendarDate ? addDays(day, 1) : undefined;

function scheduleChanges(records: Records, events: readonly DeviceCalendarEvent[]) {
  const dates = new Set<string>();
  function mark(day: string) {
    dates.add(day);
    const following = nextDate(day);
    if (following) dates.add(following);
  }
  for (const appointment of records.appointments) if (occupiesSchedule(appointment)) mark(appointment.date);
  for (const event of events) {
    if (event.ignored || event.end <= event.begin) continue;
    mark(localDate(new Date(event.begin)));
    mark(localDate(new Date(event.end - 1)));
  }
  for (const override of records.hoursOverrides) mark(override.date);
  for (const off of records.timeOff) {
    mark(off.from);
    mark(off.through);
  }
  for (const rule of records.breaks) {
    mark(rule.from);
    for (const change of rule.changes) {
      mark(change.date);
      if (change.replacement) mark(change.replacement.date);
    }
    if (rule.repeat?.end.type === 'date') mark(rule.repeat.end.through);
    if (rule.repeat?.end.type === 'count') {
      const start = parseDate(rule.from).getDay();
      const offsets = Array.from({ length: 7 }, (_, day) => day).filter(day => rule.repeat!.weekdays.includes((start + day) % 7));
      const last = rule.repeat.end.count - 1;
      const offset = Math.floor(last / offsets.length) * 7 + offsets[last % offsets.length];
      const lastDay = addDays(rule.from, offset);
      if (/^\d{4}-\d{2}-\d{2}$/.test(lastDay)) mark(lastDay);
    }
  }
  return { dates, mark };
}

function calendarFactory(records: Records, now: Date, events: DeviceCalendarEvent[]) {
  const baseOpenings = new Map<string, Opening[]>();
  const fixedChanges = [...scheduleChanges(records, events).dates].sort();
  const followingDays = new Map<string, string | undefined>();
  function followingDay(date: string) {
    if (!followingDays.has(date)) followingDays.set(date, nextDate(date));
    return followingDays.get(date);
  }
  function fixedOpenings(date: string) {
    const cached = baseOpenings.get(date);
    if (cached) return cached;
    const fresh = freeAppointmentWindows(records, date, { now, events });
    baseOpenings.set(date, fresh);
    return fresh;
  }
  return function newCalendar() {
    const reserved = new Map<string, Opening[]>();
    const changedDays = new Set<string>();
    // Reserving time can only shrink openings, so subsequent requests of the same size can resume here.
    const searchStarts = new Map<string, string | undefined>();
    const openings = (date: string) => reserved.get(date) ?? fixedOpenings(date);
    function find(from: string | undefined, duration: number, through: string, preferEarlyStart: boolean): Slot | undefined {
      if (!Number.isInteger(duration) || duration < 1 || duration > maxAppointmentDuration) return;
      const key = `${from}/${through}/${duration}`;
      for (let start = searchStarts.has(key) ? searchStarts.get(key) : from; start && start <= through;) {
        const anchor = start;
        let transition = fixedChanges.find(day => day > anchor);
        for (const day of changedDays) if (day > anchor && (!transition || day < transition)) transition = day;
        // Between changes the clinic schedule repeats weekly. Skip a repeated pattern with no fit.
        let date: string | undefined = start;
        for (let offset = 0; offset < 7 && date && date <= through && (!transition || date < transition); offset++, date = followingDay(date)) {
          let match: Opening | undefined;
          for (const window of openings(date)) {
            if (window.duration < duration) continue;
            if (!match || (preferEarlyStart ? window.start < match.start : window.duration < match.duration
              || (window.duration === match.duration && window.start < match.start))) match = window;
          }
          if (match) {
            searchStarts.set(key, date);
            return { date, start: match.start, end: clockTime(minutes(match.start) + duration) };
          }
        }
        start = transition;
      }
      searchStarts.set(key, undefined);
    }
    function reserve(slot: Slot) {
      const updated = openings(slot.date).flatMap(window => {
        if (window.start !== slot.start) return [window];
        const duration = minutes(window.end) - minutes(slot.end);
        return duration ? [{ ...window, start: slot.end, duration }] : [];
      });
      reserved.set(slot.date, updated);
      changedDays.add(slot.date);
      const following = followingDay(slot.date);
      if (following) changedDays.add(following);
    }
    return { find, reserve };
  };
}

export function draftRoster(records: Records, now: Date) {
  const today = localDate(now);
  const rows: Pick<PlanEntry, 'patient' | 'group' | 'holds'>[] = [];
  const pending = new Set(outstandingVisits(records, now).map(visit => visit.patientId));
  const unavailable = new Set(upcomingVisits(records, today, now).map(visit => visit.patientId));
  for (const patientId of pending) unavailable.add(patientId);
  const holdsByPatient = new Map<string, Hold[]>();
  const waits = new Map(records.waits.map(wait => [wait.id, wait]));
  for (const hold of bookingBlockers(records)) {
    if (!hold.patientId) continue;
    const wait = hold.kind === 'Blocking waits' ? waits.get(hold.id) : undefined;
    const blocker: Hold = { title: hold.title, type: 'task' };
    if (wait?.type === 'Patient reply') blocker.type = 'reply';
    else if (wait) {
      blocker.type = wait.type === 'Laboratory return' ? 'lab' : 'other';
      blocker.waitingDays = Math.max(0, daysBetween(wait.startedOn, today));
    }
    const holds = holdsByPatient.get(hold.patientId) ?? [];
    holds.push(blocker);
    holdsByPatient.set(hold.patientId, holds);
  }
  for (const patient of readyToBookPatients(records, today)) {
    if (!unavailable.has(patient.id)) rows.push({ patient, group: 'ready', holds: [] });
  }
  for (const patient of records.patients) {
    const holds = holdsByPatient.get(patient.id);
    if (patient.status !== 'Active' || unavailable.has(patient.id) || !holds) continue;
    const group = (['reply', 'lab', 'task'] as const).find(type => holds.some(hold => hold.type === type)) ?? 'other';
    rows.push({ patient, group, holds });
  }
  for (const patient of assignedPatients(records)) {
    if (unavailable.has(patient.id)) continue;
    const holds = holdsByPatient.get(patient.id);
    const group = holds?.some(hold => hold.type === 'reply') ? 'reply' : holds ? 'assigned-blocked' : 'assigned';
    rows.push({ patient, group, holds: holds ?? [] });
  }
  return rows;
}

export function rankedDraftRoster(records: Records, estimates: Estimates, now: Date, reviewedDates: ReviewedDates, useDurationDefaults = false) {
  const today = localDate(now);
  const lastVisits = new Map<string, string>();
  for (const visit of records.appointments) {
    if (visit.kind !== 'Visit' || visit.status !== 'Completed' || visit.date > today) continue;
    if (visit.date > (lastVisits.get(visit.patientId) ?? '')) lastVisits.set(visit.patientId, visit.date);
  }
  const groups: Record<Group, PlanEntry[]> = {
    ready: [], lab: [], task: [], other: [], assigned: [], 'assigned-blocked': [], reply: [],
  };
  for (const { patient, group, holds } of draftRoster(records, now)) {
    const estimate = estimates[patient.id];
    const session = nextSessionEstimate(records, patient, useDurationDefaults);
    groups[group].push({
      patient: { ...patient, assignedOn: assignmentDate(patient, reviewedDates, today) },
      group, holds, purpose: 'purpose' in session ? session.purpose : undefined, lastAppointmentOn: lastVisits.get(patient.id),
      duration: estimate?.minutes ?? session.durationMinutes,
      usesDefaultDuration: estimate?.minutes === undefined && session.source === 'fallback',
    });
  }

  const compareRankDate = (left: PlanEntry, right: PlanEntry) => planReferenceDate(left).localeCompare(planReferenceDate(right));
  const activeQueue = activeRankingGroups.flatMap(group => groups[group]);
  const treatmentToReview = activeQueue.filter(({ patient }) => !isReviewDate(reviewedDates.treatment[patient.id], today));
  const usesTreatmentDates = activeQueue.length > 0 && treatmentToReview.length === 0;
  const scores = new Map(activeQueue.map(item => {
    const { patient } = item;
    const treatmentStart = reviewedDates.treatment[patient.id];
    const treatmentPoints = usesTreatmentDates && isReviewDate(treatmentStart, today)
      ? Math.min(5, Math.floor(daysBetween(treatmentStart, today) / 30))
      : 0;
    return [patient.id, Math.max(0, daysBetween(planReferenceDate(item), today)) + urgencyPoints[patient.priority] + treatmentPoints];
  }));
  const compareActive = (left: PlanEntry, right: PlanEntry) => (scores.get(right.patient.id) ?? 0) - (scores.get(left.patient.id) ?? 0)
    || compareRankDate(left, right);
  for (const group of groupOrder) {
    groups[group].sort((left, right) => {
      const result = group === 'assigned' || group === 'assigned-blocked'
        ? (left.patient.assignedOn ?? lastCalendarDate).localeCompare(right.patient.assignedOn ?? lastCalendarDate)
          || left.patient.createdOn.localeCompare(right.patient.createdOn)
        : compareActive(left, right);
      return result || left.patient.name.localeCompare(right.patient.name, 'tr');
    });
  }
  activeQueue.sort(compareActive);
  return { groups, activeQueue, treatmentToReview, usesTreatmentDates };
}

export function preparePlan(records: Records, estimates: Estimates, now: Date, reviewedDates: ReviewedDates = emptyReviewedDates,
  events: DeviceCalendarEvent[] = [], useDurationDefaults = false) {
  const { groups, activeQueue, treatmentToReview, usesTreatmentDates } = rankedDraftRoster(records, estimates, now, reviewedDates, useDurationDefaults);
  const today = localDate(now);
  const start = nextDate(today);
  const nextWorkingDay = start ? nextClinicDates(records, today)[0] : undefined;
  const afterNextWorkingDay = nextWorkingDay ? nextDate(nextWorkingDay) : start;
  const fillThrough = addDays(today, Math.min(fillWindowDays, daysBetween(today, lastCalendarDate)));
  const activeReadyLab = new Set(returnedLabPatients(records, today, now).ready.map(({ patient }) => patient.id));
  const appointments = records.appointments.filter(item => item.date >= today && occupiesSchedule(item));
  const fixedDates = [
    ...(nextWorkingDay ? [nextWorkingDay] : []),
    ...appointments.map(item => item.date),
  ];
  const patientNames = new Map(records.patients.map(patient => [patient.id, patient.name]));
  const newCalendar = calendarFactory(records, now, events);
  return function plan(activeOrder?: readonly string[], preferEarlyStart = false) {
    const draftGroups = Object.fromEntries(groupOrder.map(group => [group, groups[group].map(item => ({ ...item }))])) as Record<Group, PlanEntry[]>;
    const entries = groupOrder.flatMap(group => draftGroups[group]);
    const byId = new Map(entries.map(item => [item.patient.id, item]));
    const queue = activeQueue.map(item => byId.get(item.patient.id)!);
    if (activeOrder) {
      const positions = new Map(activeOrder.map((id, index) => [id, index]));
      queue.sort((left, right) => (positions.get(left.patient.id) ?? positions.size) - (positions.get(right.patient.id) ?? positions.size));
    }
    const calendar = newCalendar();
    function place(item: PlanEntry, from: string | undefined, through: string, earliest = false) {
      item.suggestion = calendar.find(from, item.duration, through, earliest);
      if (item.suggestion) calendar.reserve(item.suggestion);
    }
    if (nextWorkingDay) {
      for (const item of draftGroups.ready) place(item, nextWorkingDay, nextWorkingDay);
      if (nextWorkingDay <= fillThrough) {
        for (const item of draftGroups.assigned) place(item, nextWorkingDay, nextWorkingDay);
      }
    }
    for (const item of [...queue, ...draftGroups.assigned, ...draftGroups['assigned-blocked']]) {
      if (item.suggestion || !afterNextWorkingDay) continue;
      const through = usesFillWindow(item.group) ? fillThrough : lastCalendarDate;
      place(item, afterNextWorkingDay, through, preferEarlyStart && item.patient.status === 'Active');
      if (item.holds.length && item.suggestion) item.protectsCapacity = true;
    }
    const dates = [...new Set([...fixedDates, ...entries.flatMap(item => item.suggestion ? [item.suggestion.date] : [])])].sort();
    return { groups: draftGroups, entries, appointments, dates, fillThrough, nextWorkingDay, activeReadyLab, patientNames,
      rankingPatients: queue.map(({ patient }) => patient), treatmentToReview: treatmentToReview.length, usesTreatmentDates };
  };
}

export function buildPlan(records: Records, estimates: Estimates, now: Date, reviewedDates?: ReviewedDates, activeOrder?: readonly string[]) {
  return preparePlan(records, estimates, now, reviewedDates)(activeOrder);
}

export type CalendarPlan = ReturnType<typeof buildPlan>;
