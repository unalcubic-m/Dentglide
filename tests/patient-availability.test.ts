import { describe, expect, it } from 'vitest';
import { computeBalancedDraft } from '../src/domain/balanced-draft';
import { compareBookingDrafts, recordsWithProposedVisit } from '../src/domain/booking-forecast';
import { forecastQueue } from '../src/components/useCallForecasts';
import { callArrowDestinations, callSlotsOnDate, nextCallOffer } from '../src/domain/call-suggestions';
import { localTimestamp } from '../src/domain/device-calendar';
import { decodeRecords, emptyRecords, type Patient, type Visit } from '../src/domain/model';
import { deletePatient } from '../src/domain/patient-management';
import { isCallDeclined, recordPatientDecline, undoPatientDecline } from '../src/domain/patient-availability';
import { saveAppointment } from '../src/domain/workflows';
import { makeBackup, readBackup } from '../src/storage/encryption';
import { readRecordsSnapshot } from '../src/storage/repository';
import { bestForecastOffer } from '../src/screens/draft-impact';

const now = new Date(2030, 11, 6, 13);
const monday = '2030-12-09';
const tuesday = '2030-12-10';
const slot = { date: monday, start: '09:00', end: '09:30' };
const time = { ...slot, patientId: 'a' };
const day = { patientId: 'a', date: monday };
function recordsForCalls() {
  const records = emptyRecords();
  records.patients = ['a', 'b', 'c', 'd'].map((id): Patient => ({
    id, name: id.toUpperCase(), email: '', phone: '', createdOn: '2030-10-01', status: id === 'd' ? 'Assigned' : 'Active',
    summary: '', nextAction: '', priority: 'Normal', priorityNote: '', initialNextSession: { durationMinutes: 30, purpose: 'Test' },
  }));
  return records;
}

describe('stored patient availability', () => {
  it('reads previous snapshots without rewriting and preserves new exclusions in backups', async () => {
    const records = recordsForCalls();
    const { patientDeclines: _, ...legacy } = records;
    expect(readRecordsSnapshot(JSON.stringify(legacy))).toEqual({ records });
    const saved = recordPatientDecline(records, time);
    const passphrase = 'test-only passphrase';
    await expect(readBackup(await makeBackup(saved, passphrase), passphrase)).resolves.toEqual(saved);
    expect(() => decodeRecords({ ...saved, patientDeclines: [{ ...time, end: undefined }] })).toThrow();
    expect(() => decodeRecords({ ...saved, patientDeclines: [{ ...day, patientId: 'missing' }] })).toThrow();
    expect(decodeRecords(deletePatient(saved, 'a')).patientDeclines).toEqual([]);
  });

  it('keeps time and day refusals patient-specific, idempotent and individually undoable', () => {
    const records = recordPatientDecline(recordsForCalls(), time);
    const saved = recordPatientDecline(records, day);
    expect(recordPatientDecline(saved, time)).toBe(saved);
    expect(isCallDeclined(saved.patientDeclines, 'b', slot)).toBe(false);
    const restored = undoPatientDecline(saved, day);
    expect(isCallDeclined(restored.patientDeclines, 'a', { ...slot, start: '09:15' })).toBe(true);
    expect(isCallDeclined(restored.patientDeclines, 'a', { ...slot, start: '09:30', end: '10:00' })).toBe(false);
    const visit: Visit = { ...slot, id: 'v', kind: 'Visit', patientId: 'a', status: 'Scheduled',
      procedure: '', title: 'Test', notes: '', exceptions: [] };
    expect(() => saveAppointment(restored, visit, {}, now)).toThrow('declined');
    expect(saveAppointment(restored, { ...visit, patientId: 'b' }, {}, now).appointments).toHaveLength(1);
    const bookedBeforeRefusal = recordPatientDecline(saveAppointment(recordsForCalls(), visit, {}, now), day);
    expect(saveAppointment(bookedBeforeRefusal, { ...visit, title: 'New title' }, {}, now).appointments[0].title).toBe('New title');
  });

  it('repairs the balanced worker draft without moving other valid active suggestions, considering device events', () => {
    const records = recordPatientDecline(recordsForCalls(), time);
    const event = { id: 'busy', eventId: 'busy', calendar: '', title: '', ignored: false, allDay: false,
      begin: localTimestamp(monday, '10:30'), end: localTimestamp(monday, '11:00') };
    const plan = computeBalancedDraft({ records, now, events: [event], useDurationDefaults: true }).plan;
    expect(plan.groups.ready.map(entry => entry.suggestion?.start)).toEqual(['11:00', '09:30', '10:00']);
    const later = recordPatientDecline(records, day);
    const laterPlan = computeBalancedDraft({ records: later, now }).plan;
    expect(laterPlan.groups.ready[0].suggestion?.date).toBe(tuesday);
    expect(nextCallOffer(later, later.patientDeclines, 'a', monday, 30, laterPlan, { now }, monday)).toBeUndefined();
    expect(nextCallOffer(later, later.patientDeclines, 'a', monday, 30, laterPlan, { now }, tuesday)?.date).toBe(tuesday);
  });

  it('restores eligible day selections and reports the impact of each arrow and gap offer', () => {
    const records = recordsForCalls();
    const plan = computeBalancedDraft({ records, now }).plan;
    const request = { records, patientId: 'd', declines: [], slot, duration: 30, plan, search: { now } };
    expect(callArrowDestinations(request).nextSlot?.impact).toMatchObject({ laterSameDay: 1, laterDay: 0 });
    expect(callArrowDestinations({ ...request, patientId: 'a' }).nextSlot?.impact).toMatchObject({ earlierSameDay: 1, delayed: 0 });
    const remembered = { date: monday, start: '12:05', end: '12:35' };
    const back = callArrowDestinations({ ...request, slot: { ...slot, date: tuesday }, remembered: new Map([[monday, remembered]]) });
    expect(back.previousDay).toMatchObject(remembered);
  });

  it('fits an off-grid gap after a refusal without exposing the refused interval', () => {
    const records = recordPatientDecline(recordsForCalls(), { ...day, start: '14:00', end: '14:07' });
    const range = { date: monday, start: '14:03', end: '14:42' };
    const suggestions = callSlotsOnDate(records, records.patientDeclines, 'a', monday, 30, { now }, range);
    expect(suggestions[0]).toMatchObject({ date: monday, start: '14:07', end: '14:37' });
    expect(suggestions.every(option => !isCallDeclined(records.patientDeclines, 'a', option))).toBe(true);
  });

  it.each(['first', 'optimum', 'balanced'] as const)('compares actual draft outcomes for %s booking calls', bookingAlgorithm => {
    const records = { ...recordsForCalls(), bookingAlgorithm };
    const plan = computeBalancedDraft({ records, now }).plan;
    const proposed = recordsWithProposedVisit(records, 'd', slot);
    const booked = saveAppointment(records, { ...slot, id: 'real-booking', patientId: 'd', kind: 'Visit', status: 'Scheduled',
      procedure: '', title: 'Test', notes: '', exceptions: [] }, {}, now);
    const forecast = computeBalancedDraft({ records: proposed, now }).plan;
    const actual = computeBalancedDraft({ records: booked, now }).plan;
    expect(forecast.groups.ready).toEqual(actual.groups.ready);
    // The shared planner shifts all three waiting patients; forecasting only the
    // directly overlapping patient would miss the other two same-day movements.
    expect(compareBookingDrafts(plan, forecast, 'd')).toMatchObject({ laterSameDay: 3, laterDay: 0 });
    const narrow = { ...records, hoursOverrides: [{ date: monday, windows: [{ start: '09:00', end: '10:30' }] }] };
    const before = computeBalancedDraft({ records: narrow, now }).plan;
    const after = computeBalancedDraft({ records: recordsWithProposedVisit(narrow, 'd', slot), now }).plan;
    expect(compareBookingDrafts(before, after, 'd')).toMatchObject({ laterSameDay: 2, laterDate: 1, laterDay: 1 });
    expect(records.appointments).toEqual([]);
    expect(records.patients.find(p => p.id === 'd')?.status).toBe('Assigned');
  });

  it('waits for alternatives before recommending a disruptive time and accepts an unchanged time immediately', () => {
    const records = recordsForCalls();
    records.hoursOverrides = [{ date: monday, windows: [{ start: '09:00', end: '10:30' }, { start: '14:00', end: '14:30' }] }];
    const afternoon = { ...slot, start: '14:00', end: '14:30' };
    const plan = computeBalancedDraft({ records, now }).plan;
    // Select the three occupied times and the one free time from the actual draft.
    const times = [slot, { ...slot, start: '09:30', end: '10:00' }, { ...slot, start: '10:00', end: '10:30' }, afternoon];
    const results = times.map(time => {
      const booked = computeBalancedDraft({ records: recordsWithProposedVisit(records, 'd', time), now }).plan;
      return compareBookingDrafts(plan, booked, 'd');
    });
    const disruptive = times.find((_, i) => results[i].delayed > 0)!;
    const unchanged = times.find((_, i) => !results[i].delayed && !results[i].earlierSameDay && !results[i].earlierDate)!;
    expect(disruptive).toBeDefined();
    expect(unchanged).toBeDefined();
    const disruptiveImpact = results[times.indexOf(disruptive)];
    const unchangedImpact = results[times.indexOf(unchanged)];
    expect(bestForecastOffer([disruptive, unchanged], s => s === disruptive ? disruptiveImpact : undefined)).toBeUndefined();
    expect(bestForecastOffer([disruptive, unchanged], s => s === unchanged ? unchangedImpact : undefined)).toMatchObject(unchanged);
  });

  it('reuses one ongoing forecast across an arrow and the selected offer', async () => {
    const records = recordsForCalls();
    const plan = computeBalancedDraft({ records, now }).plan;
    const slots = [slot, { ...slot, start: '09:30', end: '10:00' }];
    const computed: string[] = [];
    const queue = forecastQueue(records, async (patientId, item) => {
      computed.push(item.start);
      const next = computeBalancedDraft({ records: recordsWithProposedVisit(records, patientId, item), now }).plan;
      return compareBookingDrafts(plan, next, patientId);
    });
    const complete = new Promise<void>(resolve => {
      queue.subscribe('d', slots, () => { if (queue.get('d', slots[1])?.result) resolve(); });
    });
    const close = queue.subscribe('d', [slot], () => {});
    await complete;
    expect(computed).toEqual(['09:00', '09:30']);
    expect(queue.get('d', slot)?.result?.laterSameDay).toBe(3);
    close();
  });
});
