import type { DeviceCalendarEvent } from './device-calendar';
import { confirmedReviewDates } from './draft-review-dates';
import { preparePlan, planReferenceDate, usesFillWindow, type CalendarPlan, type Estimates, type PlanEntry } from './draft-plan';
import { draftScores, movableActiveOrder, projectedGap, requiredDelay, scheduledActiveSlots } from './draft-scoring';
import type { Records } from './model';
import { reviseCallDraft } from './call-suggestions';

export type BalancedDraftInput = { records: Records; now: Date; events?: DeviceCalendarEvent[]; estimates?: Estimates; useDurationDefaults?: boolean };
export type BalancedDraftResult = { plan: CalendarPlan; exhaustive: boolean; orders: number };
export type BalancedDraftMessage =
  | { type: 'initial'; plan: CalendarPlan }
  | ({ type: 'complete' } & BalancedDraftResult)
  | { type: 'error' };

const exactOrderLimit = 8;
const templateCacheSize = 64;

function canSearchEveryOrder(kinds: ReadonlyMap<string, number>) {
  // Six patients need at most 720 orders. For seven or eight, only attempt the
  // full search if every distinct layout fits in the cache for both slot policies.
  if (kinds.size <= 6) return true;
  if (kinds.size > exactOrderLimit) return false;
  const counts = new Map<number, number>();
  let patients = 0;
  let layouts = 1;
  for (const kind of kinds.values()) {
    const count = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, count);
    patients++;
    // Number of distinct orders of a multiset after adding one patient.
    layouts = layouts * patients / count;
  }
  return layouts * 2 <= templateCacheSize;
}

function visitPermutations(order: string[], index: number, visit: (order: string[]) => void) {
  if (index === order.length) {
    visit(order);
    return;
  }
  for (let next = index; next < order.length; next++) {
    [order[index], order[next]] = [order[next], order[index]];
    visitPermutations(order, index + 1, visit);
    [order[index], order[next]] = [order[next], order[index]];
  }
}

function improveQueue(baseline: string[], entries: Map<string, PlanEntry>, bestOrder: () => string[],
  currentPlan: () => CalendarPlan, evaluate: (order: string[]) => void) {
  // Budget complete rosters per search. Larger queues use fewer trials, never fewer patients.
  const budget = Math.max(12, Math.min(512, Math.floor(12_000 / baseline.length)));
  const visited = new Set<string>();
  function trial(sequence: string[]) {
    const key = JSON.stringify(sequence);
    if (visited.size >= budget || visited.has(key)) return;
    visited.add(key);
    evaluate(sequence);
  }
  trial(baseline);
  const oldest = (a: string, b: string) => planReferenceDate(entries.get(a)!).localeCompare(planReferenceDate(entries.get(b)!));
  const longest = (a: string, b: string) => entries.get(b)!.duration - entries.get(a)!.duration;
  trial([...baseline].sort(oldest));
  trial([...baseline].sort((a, b) => longest(a, b) || oldest(a, b)));
  trial([...baseline].sort((a, b) => longest(b, a) || oldest(a, b)));

  for (let pass = 0; pass < 4 && visited.size < budget; pass++) {
    const order = bestOrder();
    const gaps = new Map(currentPlan().entries.map(entry => [entry.patient.id, projectedGap(entry) ?? Infinity]));
    const targets = [...order].sort((a, b) => gaps.get(b)! - gaps.get(a)! || longest(a, b));
    // Move patients with the longest projected waits first. Explore later placements as well
    // so a long session can retain a contiguous opening and shorter sessions can fit around it.
    for (const id of targets) {
      const original = order.indexOf(id);
      const positions = [0, original - 1, Math.floor(original / 2), original + 1,
        Math.floor((order.length + original) / 2), order.length - 1];
      for (const position of positions) {
        if (position < 0 || position >= order.length || position === original) continue;
        const sequence = [...order];
        sequence.splice(original, 1);
        sequence.splice(position, 0, id);
        trial(sequence);
        if (visited.size >= budget) return;
      }
    }
    if (bestOrder() === order) break;
  }
}

export function computeBalancedDraft(input: BalancedDraftInput, onInitial?: (plan: CalendarPlan) => void): BalancedDraftResult {
  const build = preparePlan(input.records, input.estimates ?? {}, input.now, confirmedReviewDates(input.records), input.events, input.useDurationDefaults);
  const baseline = build();
  onInitial?.(baseline);
  const initialSlots = scheduledActiveSlots(baseline);
  const original = movableActiveOrder(baseline, baseline, initialSlots);
  const entries = new Map(baseline.entries.map(entry => [entry.patient.id, entry]));
  const initialSuggestions = new Map(baseline.entries.map(entry => [entry.patient.id, entry.suggestion]));
  let bestOrder = original;
  let bestEarly = false;
  let bestQuality = [...draftScores(baseline, 0).worstThenMean, 0];
  let checked = 0;

  // For any one queue order, post-first-day placement depends on each patient's duration and
  // date horizon. Reuse placements for identical patterns while scoring the actual patients.
  const kinds = new Map(original.map(id => {
    const entry = entries.get(id)!;
    return [id, entry.duration * 2 + Number(usesFillWindow(entry.group))];
  }));
  const exhaustive = canSearchEveryOrder(kinds);
  function template(order: string[], early: boolean) {
    const plan = build(order, early);
    const byId = new Map(plan.entries.map(entry => [entry.patient.id, entry]));
    return { plan, byId, slots: order.map(id => byId.get(id)!.suggestion) };
  }
  const cache = new Map<string, ReturnType<typeof template>>();
  function candidate(order: string[], early: boolean) {
    if (!exhaustive) return build(order, early);
    const key = Number(early) + '/' + order.map(id => kinds.get(id)).join(',');
    const cached = cache.get(key);
    if (cached) {
      order.forEach((id, position) => { cached.byId.get(id)!.suggestion = cached.slots[position]; });
      return cached.plan;
    }
    const item = template(order, early);
    if (cache.size < templateCacheSize) cache.set(key, item);
    return item.plan;
  }
  function evaluate(order: string[]) {
    checked++;
    for (const early of [false, true]) {
      const plan = candidate(order, early);
      const delay = requiredDelay(plan, initialSlots);
      if (!Number.isFinite(delay)) continue;
      const quality = draftScores(plan, delay).worstThenMean;
      const changes = plan.entries.reduce((sum, { patient, suggestion }) => {
        const previous = initialSuggestions.get(patient.id);
        return sum + Number(previous?.date !== suggestion?.date || previous?.start !== suggestion?.start);
      }, 0);
      quality.push(changes);
      const difference = quality.findIndex((value, index) => value !== bestQuality[index]);
      if (difference < 0 || quality[difference] >= bestQuality[difference]) continue;
      bestQuality = quality;
      bestOrder = [...order];
      bestEarly = early;
    }
  }
  if (exhaustive) visitPermutations([...original], 0, evaluate);
  else improveQueue(original, entries, () => bestOrder, () => build(bestOrder, bestEarly), evaluate);
  const plan = reviseCallDraft(input.records, input.records.patientDeclines ?? [], build(bestOrder, bestEarly),
    { now: input.now, events: input.events });
  return { plan, exhaustive, orders: checked };
}
