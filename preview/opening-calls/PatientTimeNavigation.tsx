import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { BalancedDraftState } from '../../src/components/useBalancedDraft';
import type { Slot } from '../../src/domain/model';
import type { BookingNavigationProps } from '../../src/screens/Appointment';
import { isCallDeclined } from './merged-model';
import { getMergedSnapshot, subscribeMerged } from './merged-store';
import { callArrowDestinations } from './patient-call-model';
import { PatientTimeArrows } from '../../src/screens/PatientTimeNavigation';

export default function PatientTimeNavigation({ records, patientId, slot, duration, draft, search, from, through,
  disabled, onSelect }: BookingNavigationProps & { draft: BalancedDraftState }) {
  const { declines } = useSyncExternalStore(subscribeMerged, getMergedSnapshot);
  const remembered = useRef(new Map<string, Slot>());
  const { date, start, end } = slot;
  useLayoutEffect(() => {
    const selection = { date, start, end };
    if (date && start && end > start && !isCallDeclined(declines, patientId, selection)) {
      remembered.current.set(date, selection);
    }
  }, [date, start, end, declines, patientId]);
  const destinations = useMemo(() => disabled ? undefined : callArrowDestinations({
    records, patientId, slot, duration, plan: draft.plan, declines, remembered: remembered.current,
    search, range: { from, through },
  }), [disabled, records, patientId, slot, duration, draft.plan, declines, search, from, through]);
  const draftReady = (records.bookingAlgorithm ?? 'balanced') !== 'balanced' || draft.status === 'ready';
  const assigned = records.patients.some(patient => patient.id === patientId && patient.status === 'Assigned');
  return <PatientTimeArrows slot={slot} assigned={assigned} destinations={destinations}
    draftStatus={draftReady ? 'ready' : draft.status} onSelect={onSelect} />;
}
