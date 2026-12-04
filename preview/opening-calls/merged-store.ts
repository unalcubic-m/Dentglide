import { updateCallbacksForBookings } from '../../src/domain/booking-callbacks';
import { formatDate } from '../../src/domain/dates';
import { decodeRecords, type Records, type Slot, type Visit } from '../../src/domain/model';
import { nextSessionEstimate } from '../../src/domain/next-sessions';
import { deleteAppointment, saveAppointment } from '../../src/domain/workflows';
import type { Repository } from '../../src/storage/repository';
import { createCallFixtureRecords } from './full-fixture';
import { canBookOffer, isCallDeclined, type Decline } from './merged-model';
import { date } from './scenario';

type Undo =
  | { kind: 'decline'; decline: Decline }
  | { kind: 'booking'; visit: Visit; promoted: boolean };

type Snapshot = { records: Records; declines: Decline[]; feedback?: string; undo?: Undo };
const key = 'dentglide-preview-merged-openings-v1';
const listeners = new Set<() => void>();
let cached: Snapshot;
let savedText: string | null | undefined;

export function getMergedSnapshot(): Snapshot {
  const raw = localStorage.getItem(key);
  if (savedText !== raw || !cached) {
    cached = raw ? JSON.parse(raw) as Snapshot : { records: createCallFixtureRecords(), declines: [] };
    savedText = raw;
  }
  return cached;
}

export function subscribeMerged(notify: () => void) {
  listeners.add(notify);
  const sync = (event: StorageEvent) => { if (event.key === key || event.key === null) notify(); };
  window.addEventListener('storage', sync);
  return () => { listeners.delete(notify); window.removeEventListener('storage', sync); };
}

function persist(next: Snapshot) {
  const raw = JSON.stringify(next);
  localStorage.setItem(key, raw);
  cached = next;
  savedText = raw;
  listeners.forEach(notify => notify());
}

function bookingUnchanged(records: Records, visit: Visit) {
  const current = records.appointments.find(row => row.id === visit.id);
  return JSON.stringify(current) === JSON.stringify(visit) && !records.notes.some(row => row.appointmentId === visit.id);
}

export const mergedRepository: Repository = {
  async load() { return getMergedSnapshot().records; },
  async update(change) {
    const current = getMergedSnapshot();
    const records = decodeRecords(change(current.records));
    const existingIds = new Set(current.records.appointments.map(item => item.id));
    const newVisits = records.appointments.filter((item): item is Visit => item.kind === 'Visit'
      && item.status === 'Scheduled' && !existingIds.has(item.id));
    if (newVisits.some(visit => isCallDeclined(current.declines, visit.patientId, visit))) {
      throw new Error('Hasta bu saatte uygun değil. Başka bir saat seçin.');
    }
    if (newVisits.length === 1) {
      saveBookedVisit(current, records, newVisits[0]);
      return records;
    }
    const undo = current.undo;
    const invalidate = undo?.kind === 'booking' && !bookingUnchanged(records, undo.visit);
    persist(invalidate ? { records, declines: current.declines } : { ...current, records });
    return records;
  },
};

function saveBookedVisit(previous: Snapshot, records: Records, visit: Visit) {
  const patient = records.patients.find(row => row.id === visit.patientId)!;
  const promoted = previous.records.patients.some(row => row.id === patient.id && row.status === 'Assigned') && patient.status === 'Active';
  persist({ ...previous, records, feedback: `${patient.name} · ${formatDate(visit.date)}, ${visit.start} randevusu kaydedildi.`,
    undo: { kind: 'booking', visit, promoted } });
}

function sameDecline(a: Decline, b: Decline) {
  return a.patientId === b.patientId && a.date === b.date && a.start === b.start && a.end === b.end;
}

export function declineMerged(decline: Decline) {
  const current = getMergedSnapshot();
  const patient = current.records.patients.find(row => row.id === decline.patientId);
  if (!patient) throw new Error('Hasta kaydı artık bulunamıyor.');
  if (current.declines.some(row => row.patientId === patient.id && row.date === decline.date &&
    (!row.start || sameDecline(row, decline)))) return;
  const period = decline.start ? `${decline.start}–${decline.end}` : 'gün boyu';
  persist({ ...current, declines: [...current.declines, decline],
    feedback: `${patient.name} · ${formatDate(decline.date)}, ${period} uygun değil.`, undo: { kind: 'decline', decline } });
}

export function bookMerged(patientId: string, slot: Slot) {
  const current = getMergedSnapshot();
  const { records, declines } = current;
  const patient = records.patients.find(row => row.id === patientId);
  if (!patient || !canBookOffer(records, declines, patientId, slot)) {
    throw new Error('Bu saat veya hasta artık uygun değil. Güncel önerilerden başka bir saat seçin.');
  }
  const visit: Visit = { ...slot, id: crypto.randomUUID(), kind: 'Visit', patientId,
    title: nextSessionEstimate(records, patient, true).purpose || patient.nextAction || 'Randevu',
    status: 'Scheduled', procedure: '', notes: '', exceptions: [] };
  const saved = saveAppointment(records, visit, {}, new Date(date + 'T13:00:00'));
  const next = decodeRecords(updateCallbacksForBookings(records, saved, date));
  const booked = next.appointments.find((row): row is Visit => row.kind === 'Visit' && row.id === visit.id)!;
  saveBookedVisit(current, next, booked);
}

export function undoMerged() {
  const { records, declines, undo } = getMergedSnapshot();
  if (!undo) return;
  const feedback = 'İşlem geri alındı.';
  if (undo.kind === 'decline') {
    persist({ records, declines: declines.filter(row => !sameDecline(row, undo.decline)), feedback });
    return;
  }
  const visit = undo.visit;
  if (!bookingUnchanged(records, visit)) throw new Error('Randevu değiştiği için bu işlem geri alınamıyor.');
  const next = deleteAppointment(records, visit.id);
  if (undo.promoted && !next.appointments.some(row => row.kind === 'Visit' && row.patientId === visit.patientId &&
    (row.status === 'Scheduled' || row.status === 'Completed'))) {
    next.patients = next.patients.map(row => row.id === visit.patientId && row.status === 'Active' ? { ...row, status: 'Assigned' } : row);
  }
  next.tasks = next.tasks.map(row => row.bookingCallback?.bookedVisit === visit.id
    ? { ...row, completedOn: row.completedOn === date ? null : row.completedOn,
      bookingCallback: { dismissedReturns: row.bookingCallback.dismissedReturns } } : row);
  persist({ records: decodeRecords(next), declines, feedback });
}
