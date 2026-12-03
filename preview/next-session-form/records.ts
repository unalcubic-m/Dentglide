import { z } from 'zod';
import { addDays, localDate } from '../../src/domain/dates';
import { decodeRecords, nextSessionSchema, uppercasePatientName, type NextSession, type Patient, type RecordChange, type Records, type Visit } from '../../src/domain/model';
import { fictionalRecords } from '../../src/storage/fixtures';
import { readRecordsSnapshot, type Repository } from '../../src/storage/repository';

type InitialNextSession = NextSession & { patientId: string };
export type PreviewRecords = Records & { initialNextSessions?: InitialNextSession[] };

export function planningButtonRecords(now = new Date()): Records {
  const sample = fictionalRecords(now);
  const today = localDate(now);
  const yesterday = addDays(today, -1);
  sample.appointments = sample.appointments.filter(item => item.id !== 'demo-5').map(item => {
    if (item.kind !== 'Visit') return item;
    if (item.id === 'demo-1') return { ...item, date: yesterday, title: 'İmplant ölçüsü', status: 'Completed' };
    if (item.id === 'demo-3') return { ...item, date: yesterday, title: 'Kron hazırlığı', status: 'Completed',
      nextSession: { purpose: 'Kron provası', durationMinutes: 45 } };
    return item;
  });
  sample.waits.push({ id: 'demo-returned-lab', patientId: 'demo-mira', type: 'Laboratory return', title: 'İmplant altyapısı',
    status: 'Resolved', blocks: true, startedOn: addDays(today, -5), reviewOn: today, endedOn: today, notes: '' });
  return sample;
}

export function seedPlanningOutcomeExamples(records: Records, addMissing: boolean, now = new Date()): Records {
  const today = localDate(now);
  const createdOn = addDays(today, -45);
  const examples = [
    { id: 'demo-today-defne', name: 'Defne Ardıl', start: '09:00', end: '09:25', title: 'Dolgu kontrolü' },
    { id: 'demo-today-emir', name: 'Emir Koral', start: '09:25', end: '09:55', title: 'Kron ölçüsü',
      nextSession: { purpose: 'Kron provası', durationMinutes: 45 } },
    { id: 'demo-today-lale', name: 'Lale Sarp', start: '09:55', end: '10:25', title: 'Protez kontrolü' },
    { id: 'demo-today-selin', name: 'Selin Aytekin', start: '11:00', end: '11:25', title: 'İmplant kontrolü' },
    { id: 'demo-today-mert', name: 'Mert Ilgaz', start: '11:30', end: '11:55', title: 'Kanal tedavisi kontrolü',
      nextSession: { purpose: 'Daimi dolgu', durationMinutes: 30 } },
  ];
  const exampleVisitIds = new Set(examples.map(row => `${row.id}-visit`));
  // Update the five examples in open mockups while preserving their saved details.
  const appointments = records.appointments.map(visit => visit.kind === 'Visit' && visit.status === 'Completed'
    && visit.date === today && exampleVisitIds.has(visit.id) ? { ...visit, status: 'Scheduled' as const } : visit);
  if (!addMissing) return { ...records, appointments };

  const patientIds = new Set(records.patients.map(patient => patient.id));
  const visitIds = new Set(appointments.map(visit => visit.id));
  const patients: Patient[] = examples.filter(row => !patientIds.has(row.id)).map(({ id, name }) => ({
    id, name: uppercasePatientName(name), createdOn, status: 'Active', priority: 'Normal',
    phone: '', email: '', priorityNote: '', summary: '', nextAction: '',
  }));
  const visits: Visit[] = examples.filter(row => !visitIds.has(`${row.id}-visit`)).map(({ id, start, end, title, nextSession }) => ({
    id: `${id}-visit`, patientId: id, date: today, start, end, title, nextSession,
    kind: 'Visit', status: 'Scheduled', procedure: '', notes: '', exceptions: [],
  }));
  return { ...records, patients: [...records.patients, ...patients], appointments: [...appointments, ...visits] };
}

export function seedNextStepsExample(records: Records, now = new Date()): Records {
  const id = 'demo-next-steps-duru';
  if (records.patients.some(patient => patient.id === id)) return records;
  const today = localDate(now);
  return {
    ...records,
    patients: [...records.patients, {
      id, name: uppercasePatientName('Duru Mercan'), createdOn: addDays(today, -42), status: 'Active', priority: 'Normal',
      phone: '', email: '', priorityNote: '', nextAction: '', summary: 'Kron hazırlığı tamamlandı.',
    }],
    appointments: [...records.appointments, {
      id: `${id}-visit`, patientId: id, date: addDays(today, -2), start: '14:30', end: '15:00', title: 'Kron hazırlığı',
      kind: 'Visit', status: 'Completed', procedure: '', notes: '', exceptions: [],
      nextSession: { purpose: 'Kron provası', durationMinutes: 45 },
    }],
    tasks: [...records.tasks, {
      id: `${id}-parts`, patientId: id, title: 'Ölçü parçasını hazırla', notes: '', completedOn: null, blocks: true,
    }, {
      id: `${id}-photos`, patientId: id, title: 'Prova için fotoğrafları hazırla', notes: '', completedOn: null, blocks: false,
    }],
  };
}

const initialSessions = z.array(nextSessionSchema.extend({ patientId: z.string().min(1) }))
  .refine(rows => new Set(rows.map(row => row.patientId)).size === rows.length);

function withInitialSessions(records: Records, value: unknown): PreviewRecords {
  if (value === undefined) return records;
  const patientIds = new Set(records.patients.map(patient => patient.id));
  const plans = initialSessions.parse(value).filter(row => patientIds.has(row.patientId));
  return plans.length ? { ...records, initialNextSessions: plans } : records;
}

export class NextSessionPreviewRepository implements Repository {
  constructor(private readonly storage: Storage, private readonly key: string) {}

  private read(): PreviewRecords {
    const stored = this.storage.getItem(this.key);
    if (!stored) return fictionalRecords();
    const { records, repaired } = readRecordsSnapshot(stored);
    const snapshot = withInitialSessions(records, JSON.parse(stored).initialNextSessions);
    if (repaired) this.storage.setItem(this.key, repaired);
    return snapshot;
  }

  async load() { return this.read(); }

  async update(change: RecordChange): Promise<PreviewRecords> {
    // Keep each fictional record change and its preview-only estimates in a single storage write.
    const current = this.read();
    const changed: PreviewRecords = change(current);
    const next = withInitialSessions(decodeRecords(changed), changed.initialNextSessions ?? current.initialNextSessions);
    this.storage.setItem(this.key, JSON.stringify(next));
    return next;
  }
}
