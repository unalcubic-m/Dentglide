import { emptyReviewedDates, type ReviewedDates } from '../../src/domain/draft-review-dates';
export * from '../../src/domain/draft-review-dates';

const reviewedDatesKey = 'dentglide-phantom-reviewed-dates-v1';

export function readReviewedDates(): ReviewedDates {
  try {
    const stored = JSON.parse(sessionStorage.getItem(reviewedDatesKey) ?? '{}');
    return Object.fromEntries(Object.entries(emptyReviewedDates).map(([kind]) => {
      const dates = stored?.[kind];
      return [kind, dates && typeof dates === 'object' && !Array.isArray(dates) ? dates : {}];
    })) as ReviewedDates;
  } catch {
    return emptyReviewedDates;
  }
}

export function storeReviewedDates(dates: ReviewedDates) {
  sessionStorage.setItem(reviewedDatesKey, JSON.stringify(dates));
}
