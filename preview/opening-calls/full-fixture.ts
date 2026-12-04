import { addDays } from '../../src/domain/dates';
import { decodeRecords, emptyRecords, type Appointment, type Patient, type Records } from '../../src/domain/model';
import { deleteAppointment } from '../../src/domain/workflows';
import type { Repository } from '../../src/storage/repository';
import { date, endTime, newOpening, patients, type ScenarioState } from './scenario';

const storageKey = 'dentglide-preview-opening-calls-full-records-v1';
const lateBlock: Appointment = {
  id: 'call-demo-1630-block', date, start: newOpening, end: endTime(newOpening), title: 'Klinik toplantısı',
  kind: 'Block', patientId: null, status: 'Blocked time', notes: '', procedure: '', exceptions: [],
};

type Snapshot = {
  records: Records;
  bookings: ScenarioState['bookings'];
  promoted: string[];
  extraOpening: boolean;
};

export function createCallFixtureRecords(): Records {
  const records = emptyRecords();
  records.patients = patients.map((patient, index): Patient => {
    const createdOn = addDays(date, -30 + index);
    return {
      id: patient.id, name: patient.name, status: patient.status === 'Atanan' ? 'Assigned' : 'Active',
      email: '', phone: '', priority: 'Normal', priorityNote: '', createdOn, summary: '', nextAction: patient.visit,
      assignedOn: patient.status === 'Atanan' ? createdOn : undefined,
      confirmedTreatmentStartOn: patient.status === 'Aktif' ? createdOn : undefined,
      initialNextSession: { purpose: patient.visit, durationMinutes: 30 },
    };
  });
  records.patients.push({
    id: 'call-demo-aylin', name: 'Aylin Özen', status: 'Active', email: '', phone: '', priority: 'Normal',
    priorityNote: '', createdOn: addDays(date, -45), summary: '', nextAction: '',
  });
  records.hoursOverrides = [{ date, windows: [{ start: '13:30', end: '17:00' }] }];
  records.appointments = [
    { ...lateBlock, id: 'call-demo-prep', title: 'Vaka hazırlığı', start: '13:30', end: '14:00' },
    {
      id: 'call-demo-visit', patientId: 'call-demo-aylin', date, start: '14:30', end: '15:30',
      title: 'Protez provası', procedure: '', notes: '', kind: 'Visit', status: 'Scheduled', exceptions: [],
    },
    lateBlock,
  ];
  records.bookingDurations = { presets: [30, 60, 90], defaultMinutes: 30, firstVisitMinutes: 30 };
  return decodeRecords(records);
}

function snapshot(): Snapshot {
  const saved = localStorage.getItem(storageKey);
  return saved ? JSON.parse(saved) as Snapshot : { records: createCallFixtureRecords(), bookings: [], promoted: [], extraOpening: false };
}

function store(next: Snapshot) {
  next.records = decodeRecords(next.records);
  localStorage.setItem(storageKey, JSON.stringify(next));
  return next.records;
}

export const fullRepository: Repository = {
  async load() { return snapshot().records; },
  async update(change) {
    const current = snapshot();
    return store({ ...current, records: change(current.records) });
  },
};

const bookingId = (patientId: string) => 'call-demo-offer-' + patientId;

// Apply only changes since the last call, so browsing back into the example preserves edits in the full app.
export async function syncCallRecords(scenario: ScenarioState): Promise<Records> {
  const current = snapshot();
  const sameBookings = current.bookings.length === scenario.bookings.length && current.bookings.every((row, i) =>
    row.patientId === scenario.bookings[i].patientId && row.time === scenario.bookings[i].time);
  if (sameBookings && scenario.extraOpening === current.extraOpening) return current.records;
  let records = current.records;
  const promoted = new Set(current.promoted);
  if (scenario.extraOpening !== current.extraOpening) {
    const appointments = records.appointments.filter(item => item.id !== lateBlock.id);
    records = { ...records, appointments: scenario.extraOpening ? appointments : [...appointments, lateBlock] };
  }
  for (const previous of current.bookings) {
    if (scenario.bookings.some(row => row.patientId === previous.patientId && row.time === previous.time)) continue;
    const id = bookingId(previous.patientId);
    if (records.appointments.some(item => item.id === id)) records = deleteAppointment(records, id);
    const hasOtherVisit = records.appointments.some(item => item.patientId === previous.patientId && item.status === 'Scheduled');
    if (promoted.delete(previous.patientId) && !hasOtherVisit) {
      records = { ...records, patients: records.patients.map(patient =>
        patient.id === previous.patientId && patient.status === 'Active' ? { ...patient, status: 'Assigned' } : patient) };
    }
  }
  for (const row of scenario.bookings) {
    if (current.bookings.some(previous => previous.patientId === row.patientId && previous.time === row.time)) continue;
    const patient = records.patients.find(item => item.id === row.patientId);
    if (!patient) continue;
    const title = patients.find(item => item.id === row.patientId)!.visit;
    const appointment: Appointment = {
      id: bookingId(patient.id), patientId: patient.id, date, start: row.time, end: endTime(row.time),
      title, kind: 'Visit', status: 'Scheduled', notes: '', procedure: '', exceptions: [],
    };
    if (patient.status === 'Assigned') promoted.add(patient.id);
    records = {
      ...records, appointments: [...records.appointments, appointment],
      patients: records.patients.map(item => item.id === patient.id && item.status === 'Assigned' ? { ...item, status: 'Active' } : item),
    };
  }
  return store({ records, bookings: scenario.bookings, promoted: [...promoted], extraOpening: scenario.extraOpening });
}
