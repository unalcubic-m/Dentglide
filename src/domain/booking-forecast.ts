import type { CallOffer } from './call-suggestions';
import type { CalendarPlan } from './draft-plan';
import type { Records, Slot, Visit } from './model';

// The calendar worker uses the scheduled visit to remove its patient from the
// waiting roster and to block the chosen time, exactly as a real booking would.
// The hypothetical record never goes through persistence or calendar publishing.
export function recordsWithProposedVisit(records: Records, patientId: string, slot: Slot): Records {
  const ids = new Set(records.appointments.map(appointment => appointment.id));
  let proposalId = 'draft-offer';
  for (let index = 1; ids.has(proposalId); index++) proposalId = 'draft-offer-' + index;
  const visit: Visit = { date: slot.date, start: slot.start, end: slot.end, kind: 'Visit', status: 'Scheduled',
    id: proposalId, patientId, title: 'Appointment', notes: '', procedure: '', exceptions: [] };
  return { ...records, appointments: [...records.appointments, visit],
    patients: records.patients.map(p => p.id === patientId && p.status === 'Assigned' ? { ...p, status: 'Active' } : p) };
}

export function compareBookingDrafts(plan: CalendarPlan, booked: CalendarPlan, patientId: string): CallOffer['impact'] {
  const after = new Map(booked.groups.ready.map(entry => [entry.patient.id, entry.suggestion]));
  const changes = { earlierSameDay: 0, earlierDate: 0, laterSameDay: 0, laterDate: 0, unscheduled: 0 };
  for (const { patient, suggestion } of plan.groups.ready) {
    if (patient.id === patientId || !suggestion) continue;
    const replacement = after.get(patient.id);
    if (!replacement) changes.unscheduled++;
    else if (replacement.date > suggestion.date) changes.laterDate++;
    else if (replacement.date < suggestion.date) changes.earlierDate++;
    else if (replacement.start > suggestion.start) changes.laterSameDay++;
    else if (replacement.start < suggestion.start) changes.earlierSameDay++;
  }
  const laterDay = changes.laterDate + changes.unscheduled;
  return { ...changes, laterDay, delayed: laterDay + changes.laterSameDay };
}
