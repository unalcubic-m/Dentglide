import { activeWaits, draftScores } from '../../src/domain/draft-scoring';
import type { Records } from '../../src/domain/model';
import { maximumActiveDelayDays, movableActiveOrder, requiredDelay, scheduledActiveSlots, trialDelayLimitDays } from './optimize-plan';
import { preparePlan, type CalendarPlan, type Estimates } from './plan';
import type { ReviewedDates } from './review-dates';

const maximumMovablePatients = 9;
export { activeWaits } from '../../src/domain/draft-scoring';

export type OrderSearchInput = {
  records: Records; estimates: Estimates; reviewedDates: ReviewedDates; now: Date;
  baseline: CalendarPlan; standard: CalendarPlan; trial?: CalendarPlan;
};
export type OrderSearchResult = {
  threeDays: CalendarPlan; sevenDays: CalendarPlan; meanPlan: CalendarPlan; meanDelay: number;
  minimumMean: number | undefined; orders: number; movable: number;
};
export type OrderSearchUpdate = { checked: number; total: number } | OrderSearchResult | { error: 'too-many' | 'failed' };

export function searchActiveOrders(input: OrderSearchInput, onProgress: (checked: number, total: number) => void): OrderSearchUpdate {
  const { records, estimates, reviewedDates, now, baseline, standard, trial } = input;
  const initialSlots = scheduledActiveSlots(baseline);
  const order = movableActiveOrder(baseline, baseline, initialSlots);
  const movable = order.length;
  if (movable > maximumMovablePatients) return { error: 'too-many' };

  function draft(plan: CalendarPlan, delayLimit: number, objective: 'longestFirst' | 'worstThenMean') {
    const slots = new Map(plan.entries.map(entry => [entry.patient.id, entry.suggestion]));
    const changes = (candidate: CalendarPlan) => candidate.entries.filter(({ patient, suggestion }) => {
      const previous = slots.get(patient.id);
      return previous?.date !== suggestion?.date || previous?.start !== suggestion?.start;
    }).length;
    return { plan, delayLimit, objective, quality: draftScores(plan, requiredDelay(plan, initialSlots))[objective], changes, changeCount: 0 };
  }
  const threeDays = draft(standard, maximumActiveDelayDays, 'longestFirst');
  const sevenDays = draft(trial ?? standard, trialDelayLimitDays, 'longestFirst');
  const balanced = draft(baseline, Infinity, 'worstThenMean');
  const drafts = [threeDays, sevenDays, balanced];
  const initialWaits = activeWaits(baseline);
  let mostPlaced = initialWaits.waits.length;
  let minimumTotal = initialWaits.total;
  let checked = 0;
  const total = order.reduce((product, _, index) => product * (index + 1), 1);
  const build = preparePlan(records, estimates, now, reviewedDates);
  let lastProgress = 0;
  function evaluateOrder() {
    // Try a size-matched opening and the earlier opening on each date.
    for (const preferEarlyStart of [false, true]) {
      const candidate = build(order, preferEarlyStart);
      const delay = requiredDelay(candidate, initialSlots);
      // An infinite delay means a patient lost a slot or an extra-urgent visit moved later.
      if (!Number.isFinite(delay)) continue;
      const candidateScores = draftScores(candidate, delay);
      if (candidateScores.placed > mostPlaced || (candidateScores.placed === mostPlaced && candidateScores.total < minimumTotal)) {
        mostPlaced = candidateScores.placed;
        minimumTotal = candidateScores.total;
      }
      for (const best of drafts) {
        if (delay > best.delayLimit) continue;
        const quality = candidateScores[best.objective];
        const difference = quality.findIndex((value, index) => value !== best.quality[index]);
        if (difference >= 0 && quality[difference] > best.quality[difference]) continue;
        if (difference < 0 && best.changeCount === 0) continue;
        const changes = best.changes(candidate);
        if (difference < 0 && changes >= best.changeCount) continue;
        best.plan = candidate;
        best.quality = quality;
        best.changeCount = changes;
      }
    }
    checked++;
    if (checked % 128 === 0 && Date.now() - lastProgress >= 180) {
      onProgress(checked, total);
      lastProgress = Date.now();
    }
  }
  function visit(position: number) {
    if (position === movable) {
      evaluateOrder();
      return;
    }
    for (let next = position; next < movable; next++) {
      [order[position], order[next]] = [order[next], order[position]];
      visit(position + 1);
      [order[position], order[next]] = [order[next], order[position]];
    }
  }
  onProgress(0, total);
  visit(0);
  return {
    threeDays: threeDays.plan, sevenDays: sevenDays.plan,
    meanPlan: balanced.plan, meanDelay: requiredDelay(balanced.plan, initialSlots),
    minimumMean: mostPlaced ? minimumTotal / mostPlaced : undefined, orders: checked, movable,
  };
}
