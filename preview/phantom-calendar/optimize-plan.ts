import { activeEntries, movableActiveOrder, projectedGap, requiredDelay, scheduledActiveSlots } from '../../src/domain/draft-scoring';
export { movableActiveOrder, projectedGap, requiredDelay, scheduledActiveSlots } from '../../src/domain/draft-scoring';
import type { Records } from '../../src/domain/model';
import { preparePlan, type CalendarPlan, type Estimates } from './plan';
import type { ReviewedDates } from './review-dates';

export const maximumActiveDelayDays = 3;
export const trialDelayLimitDays = 7;
const maximumAlternatives = 120;
const priorityWeight = { Normal: 1, Urgent: 2, 'Extra urgent': 4 };

function quality(plan: CalendarPlan) {
  let unplaced = 0;
  let longest = 0;
  let penalty = 0;
  for (const entry of activeEntries(plan)) {
    const gap = projectedGap(entry);
    if (gap === undefined) unplaced++;
    else {
      longest = Math.max(longest, gap);
      penalty += gap * gap * priorityWeight[entry.patient.priority];
    }
  }
  return { unplaced, longest, penalty };
}

export function optimizePlan(records: Records, estimates: Estimates, now: Date, reviewedDates: ReviewedDates, baseline: CalendarPlan) {
  const active = activeEntries(baseline);
  const byId = new Map(active.map(entry => [entry.patient.id, entry]));
  const initialSlots = scheduledActiveSlots(baseline);
  const order = movableActiveOrder(baseline, baseline, initialSlots);
  const build = preparePlan(records, estimates, now, reviewedDates);
  const candidates = order.map((id, index) => ({ id, index, gap: projectedGap(byId.get(id)!) ?? Number.MAX_SAFE_INTEGER }))
    .filter(candidate => candidate.index > 0)
    .sort((left, right) => right.gap - left.gap);

  let best = baseline;
  let bestQuality = quality(baseline);
  let alternatives = 0;
  // Rebuild the entire draft for each earlier placement in the active queue.
  search: for (const { id, index } of candidates) {
    for (let position = index - 1; position >= 0; position--) {
      if (alternatives >= maximumAlternatives) break search;
      const sequence = [...order];
      sequence.splice(index, 1);
      sequence.splice(position, 0, id);
      const candidate = build(sequence);
      alternatives++;
      if (requiredDelay(candidate, initialSlots) > maximumActiveDelayDays) continue;
      const result = quality(candidate);
      const comparison = result.unplaced - bestQuality.unplaced || result.longest - bestQuality.longest || result.penalty - bestQuality.penalty;
      if (comparison < 0) {
        best = candidate;
        bestQuality = result;
      }
    }
  }

  const standard = { plan: best, longest: bestQuality.longest, delayLimit: maximumActiveDelayDays };
  let trial: typeof standard | undefined;
  let trialPenalty = Infinity;
  let trialAlternatives = 0;
  const standardOrder = movableActiveOrder(best, baseline, initialSlots);
  // Test moving an earlier patient back so multiple long waits can move up together.
  trialSearch: for (const [index, id] of standardOrder.entries()) {
    for (let position = index + 1; position < standardOrder.length; position++) {
      if (trialAlternatives >= maximumAlternatives) break trialSearch;
      const sequence = [...standardOrder];
      sequence.splice(index, 1);
      sequence.splice(position, 0, id);
      const candidate = build(sequence);
      trialAlternatives++;
      const delay = requiredDelay(candidate, initialSlots);
      if (delay > trialDelayLimitDays) continue;
      const result = quality(candidate);
      if (result.unplaced > bestQuality.unplaced || result.longest >= bestQuality.longest) continue;
      const comparison = trial ? result.longest - trial.longest || delay - trial.delayLimit || result.penalty - trialPenalty : -1;
      if (comparison >= 0) continue;
      trial = { plan: candidate, longest: result.longest, delayLimit: Math.max(maximumActiveDelayDays, delay) };
      trialPenalty = result.penalty;
    }
  }

  return { standard, trial };
}
