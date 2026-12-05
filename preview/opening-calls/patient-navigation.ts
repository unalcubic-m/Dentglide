import { availableTimes, eligiblePatients, initialPatientId, type ScenarioState } from './scenario';

type Offer = { offer: string; reviewing: boolean; heldForLaterDay?: boolean };
type Destination = { id: string; index?: number };
export type Screen = Offer & {
  data: ScenarioState;
  opening: string;
  patientId: string;
  trail: string[];
  position: number;
  savedOffers: Record<string, Offer>;
};

export function startOpening(data: ScenarioState, opening: string, preferred?: string): Screen {
  const candidates = eligiblePatients(data, opening);
  const patientId = (candidates.find(row => row.id === preferred) ?? candidates[0])?.id ?? '';
  return { data, opening, patientId, offer: opening, reviewing: false, trail: patientId ? [patientId] : [], position: 0, savedOffers: {} };
}

type OldScreen = Pick<Screen, 'data' | 'opening' | 'patientId' | 'offer' | 'reviewing'> & { passed?: string[] };
export function restoreNavigation(screen: OldScreen | Screen): Screen {
  if ('trail' in screen) return screen;
  const trail = [...(screen.passed ?? [])];
  if (!trail.length && screen.patientId && screen.patientId !== initialPatientId) trail.push(initialPatientId);
  if (screen.patientId && trail.at(-1) !== screen.patientId) trail.push(screen.patientId);
  const restored = { ...screen, trail, position: Math.max(0, trail.length - 1), savedOffers: {} };
  if (screen.patientId) return restored;
  // The old one-way control could advance past the last available card.
  for (let i = trail.length - 1; i >= 0; i--) {
    if (resumeOffer(restored, trail[i])) return visitPatient(restored, { id: trail[i], index: i });
  }
  return restored;
}

function resumeOffer(screen: Screen, id: string): Offer | undefined {
  const { data, opening } = screen;
  if (!availableTimes(data).includes(opening) || data.bookings.some(row => row.patientId === id)) return;
  const declines = data.declines.filter(row => row.patientId === id);
  if (declines.some(row => row.time === null)) return;
  const saved = screen.savedOffers[id];
  if (saved?.reviewing && declines.some(row => row.time === saved.offer)) return saved;
  if (saved && eligiblePatients(data, saved.offer).some(row => row.id === id)) return saved;
  if (eligiblePatients(data, opening).some(row => row.id === id)) return { offer: opening, reviewing: false };
  const lastDecline = declines.at(-1)?.time;
  if (lastDecline) return { offer: lastDecline, reviewing: true };
}

export function navigationTargets(screen: Screen) {
  function neighbour(direction: -1 | 1): Destination | undefined {
    for (let i = screen.position + direction; i >= 0 && i < screen.trail.length; i += direction) {
      const id = screen.trail[i];
      if (id !== screen.patientId && resumeOffer(screen, id)) return { id, index: i };
    }
  }
  const fresh = eligiblePatients(screen.data, screen.opening).find(row => !screen.trail.includes(row.id));
  return { previous: neighbour(-1), next: neighbour(1) ?? (fresh && { id: fresh.id }) };
}

export function visitPatient(screen: Screen, to: Destination): Screen {
  if (screen.patientId === to.id) return screen;
  const offer = resumeOffer(screen, to.id);
  if (!offer) return screen;
  const { trail, position, patientId, heldForLaterDay } = screen;
  const path = to.index === undefined ? [...trail.slice(0, position + 1), to.id] : trail;
  const savedOffers = { ...screen.savedOffers };
  if (patientId) savedOffers[patientId] = { offer: screen.offer, reviewing: screen.reviewing, heldForLaterDay };
  return { ...screen, heldForLaterDay: false, ...offer, patientId: to.id,
    trail: path, position: to.index ?? path.length - 1, savedOffers };
}

export function afterPatientClosed(screen: Screen, data: ScenarioState): Screen {
  const updated = { ...screen, data };
  const { previous, next } = navigationTargets(updated);
  const destination = next ?? previous;
  return destination ? visitPatient(updated, destination) : { ...updated, patientId: '', offer: screen.opening, reviewing: false };
}
