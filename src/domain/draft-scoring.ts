import { daysBetween } from './dates';
import type { Slot } from './model';
import { planReferenceDate, type CalendarPlan, type PlanEntry } from './draft-plan';

export function activeEntries(plan: CalendarPlan) {
  return plan.entries.filter(entry => entry.patient.status === 'Active' && entry.group !== 'reply');
}

export function projectedGap(entry: PlanEntry) {
  return entry.suggestion ? Math.max(0, daysBetween(planReferenceDate(entry), entry.suggestion.date)) : undefined;
}

export function requiredDelay(plan: CalendarPlan, initialSlots: ReadonlyMap<string, Slot>) {
  let maximum = 0;
  for (const entry of activeEntries(plan)) {
    const previous = initialSlots.get(entry.patient.id);
    if (!previous) continue;
    if (!entry.suggestion) return Infinity;
    const delay = daysBetween(previous.date, entry.suggestion.date);
    if (delay > 0 && entry.patient.priority === 'Extra urgent') return Infinity;
    maximum = Math.max(maximum, delay);
  }
  return maximum;
}

export function scheduledActiveSlots(plan: CalendarPlan) {
  return new Map(activeEntries(plan).flatMap(entry => entry.suggestion ? [[entry.patient.id, entry.suggestion] as const] : []));
}

export function movableActiveOrder(plan: CalendarPlan, baseline: CalendarPlan, initialSlots: ReadonlyMap<string, Slot>) {
  return plan.rankingPatients.map(patient => patient.id)
    .filter(id => !baseline.nextWorkingDay || initialSlots.get(id)?.date !== baseline.nextWorkingDay);
}

export function activeWaits(plan: CalendarPlan) {
  const entries = activeEntries(plan);
  const waits = entries.flatMap(entry => {
    const gap = projectedGap(entry);
    return gap === undefined ? [] : [{ entry, gap }];
  }).sort((left, right) => right.gap - left.gap);
  const total = waits.reduce((sum, { gap }) => sum + gap, 0);
  return { waits, total, unplaced: entries.length - waits.length };
}

const urgency = { Normal: 0, Urgent: 1, 'Extra urgent': 3 };

export function draftScores(plan: CalendarPlan, delay: number) {
  const { waits, total, unplaced } = activeWaits(plan);
  const urgentWait = waits.reduce((sum, { entry, gap }) => sum + gap * urgency[entry.patient.priority], 0);
  const top = [waits[0]?.gap ?? 0, waits[1]?.gap ?? 0, waits[2]?.gap ?? 0];
  return {
    longestFirst: [unplaced, ...top, total, urgentWait],
    worstThenMean: [unplaced, top[0], total, delay, top[1], top[2], urgentWait],
    placed: waits.length, total,
  };
}
