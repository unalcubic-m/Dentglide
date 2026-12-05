import type { Slot } from './model';

export function balancedDraftBookingRoute(patientId: string, slot: Slot, from: 'planning' | 'calendar' = 'planning') {
  const params = new URLSearchParams({ from, draft: 'balanced', patient: patientId, date: slot.date, start: slot.start, end: slot.end });
  return `/appointments/new?${params}`;
}
