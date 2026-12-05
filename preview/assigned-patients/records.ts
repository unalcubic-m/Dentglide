import { addDays, localDate } from '../../src/domain/dates';
import { decodeRecords, uppercasePatientName, upsert, type Patient, type Records } from '../../src/domain/model';
import { addPatientsFromList, type readPatientList } from '../../src/domain/patient-management';
import { fictionalRecords } from '../../src/storage/fixtures';
import type { Repository } from '../../src/storage/repository';

export type Assignment = { waiting: boolean; assignedOn?: string };
export type PatientStatus = Patient['status'] | 'Assigned';

type Snapshot = {
  records: Records;
  assignments: Partial<Record<string, Assignment>>;
};

const storageKey = 'dentglide-assigned-patients-mockup-v1';
const listeners = new Set<() => void>();

function exampleSnapshot(): Snapshot {
  const today = localDate();
  const records = fictionalRecords();
  const examples = [
    { id: 'assignment-older', name: 'Melis Ilgın', addedDaysAgo: 2, assignedOn: addDays(today, -15) },
    { id: 'assignment-recent', name: 'Deniz Erguvan', addedDaysAgo: 5, assignedOn: addDays(today, -5) },
    { id: 'assignment-undated', name: 'Ekin Günışığı', addedDaysAgo: 1 },
  ];
  const assignments: Snapshot['assignments'] = {};
  for (const { id, name, addedDaysAgo, assignedOn } of examples) {
    records.patients.push({
      id, name: uppercasePatientName(name), phone: '', email: '', status: 'Passive', priority: 'Normal', priorityNote: '',
      createdOn: addDays(today, -addedDaysAgo), summary: '', nextAction: '',
    });
    assignments[id] = { waiting: true, assignedOn };
  }
  return { records, assignments };
}

const stored = sessionStorage.getItem(storageKey);
let snapshot: Snapshot = stored ? JSON.parse(stored) : exampleSnapshot();

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSnapshot() { return snapshot; }

function commit(next: Snapshot) {
  sessionStorage.setItem(storageKey, JSON.stringify(next));
  snapshot = next;
  listeners.forEach(listener => listener());
  return next.records;
}

export function patientStatus(patient: Patient, assignment?: Assignment): PatientStatus {
  return assignment?.waiting ? 'Assigned' : patient.status;
}

export function assignedPatients({ records, assignments }: Snapshot) {
  return records.patients.filter(patient => assignments[patient.id]?.waiting).sort((left, right) => {
    const leftDate = assignments[left.id]?.assignedOn;
    const rightDate = assignments[right.id]?.assignedOn;
    if (leftDate !== rightDate) {
      if (!leftDate) return 1;
      if (!rightDate) return -1;
      return leftDate.localeCompare(rightDate);
    }
    return left.createdOn.localeCompare(right.createdOn) || left.name.localeCompare(right.name, 'tr');
  });
}

export function savePatient(patient: Patient, status: PatientStatus, assignedOn?: string) {
  const assignments = { ...snapshot.assignments };
  const record = updatePatientStatus(patient, status, assignments, assignedOn);
  const records = decodeRecords({ ...snapshot.records, patients: upsert(snapshot.records.patients, record) });
  commit({ records, assignments });
}

function updatePatientStatus(patient: Patient, status: PatientStatus, assignments: Snapshot['assignments'], assignedOn?: string): Patient {
  if (status === 'Assigned' || assignedOn || assignments[patient.id]) {
    assignments[patient.id] = { waiting: status === 'Assigned', assignedOn };
  }
  // Assigned patients stay outside the shared app's active lists while the mockup keeps their own status.
  return { ...patient, status: status === 'Assigned' ? 'Passive' : status };
}

function commitRecords(next: Records, assignNewPatient?: (patient: Patient) => boolean,
  statusChanges?: ReadonlyMap<string, PatientStatus>) {
  const records = decodeRecords(next);
  const existingAppointments = new Set(snapshot.records.appointments.map(item => item.id));
  const existingPatients = new Set(snapshot.records.patients.map(patient => patient.id));
  const firstBookings = new Set(records.appointments.flatMap(item =>
    item.kind === 'Visit' && item.status === 'Scheduled' && !existingAppointments.has(item.id) ? [item.patientId] : []));
  const assignments: Snapshot['assignments'] = {};
  const patients = records.patients.map(patient => {
    const assignment = snapshot.assignments[patient.id];
    if (assignment) assignments[patient.id] = assignment;
    const chosenStatus = statusChanges?.get(patient.id);
    if (chosenStatus) return updatePatientStatus(patient, chosenStatus, assignments, assignment?.assignedOn);
    if (assignNewPatient && !existingPatients.has(patient.id) && assignNewPatient(patient)) {
      return updatePatientStatus(patient, 'Assigned', assignments);
    }
    if (assignment?.waiting && firstBookings.has(patient.id)) {
      return updatePatientStatus(patient, 'Active', assignments, assignment.assignedOn);
    }
    return patient;
  });
  return commit({ records: { ...records, patients }, assignments });
}

export async function importPatientList(entries: ReturnType<typeof readPatientList>, today: string,
  createId: () => string, assignActive: boolean) {
  const previousCount = snapshot.records.patients.length;
  const records = commitRecords(addPatientsFromList(snapshot.records, entries, today, createId),
    assignActive ? patient => patient.status === 'Active' : undefined);
  const added = records.patients.length - previousCount;
  return { added, skipped: entries.length - added };
}

export const repository: Repository = {
  async load() { return snapshot.records; },
  async update(change) { return commitRecords(change(snapshot.records)); },
};

function labRecords(): Records {
  return { ...snapshot.records, patients: snapshot.records.patients.map(patient => ({
    ...patient, status: patientStatus(patient, snapshot.assignments[patient.id]),
  })) };
}

export const labCheckRepository: Repository = {
  async load() { return labRecords(); },
  async update(change) {
    const next = change(labRecords());
    const assignments = new Map(next.patients.filter(patient => patient.status === 'Assigned')
      .map(patient => [patient.id, patient.status]));
    commitRecords(next, undefined, assignments);
    return labRecords();
  },
};

export const bookingRepository: Repository = {
  async load() {
    const { records, assignments } = snapshot;
    // The shared appointment form can book an assigned patient without displaying a Passive warning.
    const patients = records.patients.map(patient =>
      assignments[patient.id]?.waiting ? { ...patient, status: 'Active' as const } : patient);
    return { ...records, patients };
  },
  update: repository.update,
};
