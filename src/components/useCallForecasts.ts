import { useEffect, useReducer } from 'react';
import type { CallOffer } from '../domain/call-suggestions';
import type { Records, Slot } from '../domain/model';
import type { SlotSearch } from '../domain/workflows';
import type { BalancedDraftState } from './useBalancedDraft';

type Impact = CallOffer['impact'];
type Calculate = (patientId: string, slot: Slot, signal: AbortSignal) => Promise<Impact>;
type Entry = {
  patientId: string; slot: Slot; listeners: Map<() => void, number>; result?: Impact; error?: true;
};
const keyFor = (patientId: string, slot: Slot) => [patientId, slot.date, slot.start, slot.end].join('/');

// One optimizer worker at a time per displayed draft. The selected offer has
// priority over other alternatives; ordinary arrows and the form share results.
export function forecastQueue(records: Records, calculate: Calculate) {
  const entries = new Map<string, Entry>();
  let running: { entry: Entry; controller: AbortController } | undefined;
  function run() {
    if (running) return;
    let next: Entry | undefined;
    let priority = Infinity;
    for (const entry of entries.values()) {
      if (entry.result || entry.error) continue;
      for (const index of entry.listeners.values()) {
        if (index < priority) { next = entry; priority = index; }
      }
    }
    if (!next) return;
    const entry = next;
    const controller = new AbortController();
    running = { entry, controller };
    void calculate(entry.patientId, entry.slot, controller.signal).then(impact => {
      if (!controller.signal.aborted) entry.result = impact;
    }).catch(() => { if (!controller.signal.aborted) entry.error = true; }).finally(() => {
      running = undefined;
      for (const notify of entry.listeners.keys()) notify();
      run();
    });
  }
  function cleanup() {
    if (running && !running.entry.listeners.size) running.controller.abort();
    for (const [key, entry] of entries) {
      if (!entry.listeners.size && (!entry.result || entries.size > 128) && running?.entry !== entry) entries.delete(key);
    }
  }
  return {
    records,
    get: (patientId: string, slot: Slot) => entries.get(keyFor(patientId, slot)),
    subscribe(patientId: string, slots: Slot[], notify: () => void) {
      const watched: Entry[] = [];
      slots.forEach((slot, priority) => {
        const key = keyFor(patientId, slot);
        const entry: Entry = entries.get(key) ?? { patientId, slot, listeners: new Map() };
        entry.listeners.set(notify, Math.min(priority, entry.listeners.get(notify) ?? Infinity));
        entries.set(key, entry);
        watched.push(entry);
      });
      run();
      return () => {
        for (const entry of watched) entry.listeners.delete(notify);
        // React can immediately resubscribe when navigating to the next slot.
        queueMicrotask(cleanup);
      };
    },
    retry(patientId: string, slots: Slot[]) {
      for (const slot of slots) {
        const entry = entries.get(keyFor(patientId, slot));
        if (entry?.error) delete entry.error;
      }
      run();
    },
  };
}

export function useCallForecasts(draft: BalancedDraftState, records: Records, patientId: string, search: SlotSearch, slots: readonly Slot[]) {
  const source = draft.forecasts?.records === records ? draft.forecasts : undefined;
  const [, update] = useReducer(value => value + 1, 0);
  // Use only slot coordinates as dependencies. Each published result rerenders
  // the screen, whose list of destination objects may be newly constructed.
  const coordinates = JSON.stringify(slots.filter(s => s.date && s.start && s.end > s.start
    && (!search.availableThrough || s.date <= search.availableThrough)).map(s => [s.date, s.start, s.end]));
  useEffect(() => {
    if (!source || !patientId) return;
    const requested = (JSON.parse(coordinates) as string[][]).map(([date, start, end]) => ({ date, start, end }));
    return source.subscribe(patientId, requested, update);
  }, [source, patientId, coordinates]);
  return {
    impactFor: (slot: Slot) => source?.get(patientId, slot)?.result,
    error: slots.some(slot => source?.get(patientId, slot)?.error),
    retry: () => { source?.retry(patientId, [...slots]); update(); },
  };
}
