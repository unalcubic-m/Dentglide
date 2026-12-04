import { describe, expect, it } from 'vitest';
import { localTimestamp } from '../../src/domain/device-calendar';
import { createCallFixtureRecords } from './full-fixture';
import { callArrowDestinations } from './patient-call-model';

const monday = '2026-12-07';
const tuesday = '2026-12-08';
const noon = { date: monday, start: '12:00', end: '12:30' };
const tuesdayMorning = { date: tuesday, start: '09:00', end: '09:30' };

function request() {
  return { records: createCallFixtureRecords(), declines: [], patientId: 'lara', slot: noon, duration: 30 };
}

describe('patient call arrows', () => {
  it('skips a refused interval in both directions for the patient who declined it', () => {
    const input = request();
    const declines = [{ patientId: 'lara', date: monday, start: '11:30', end: '12:00' }];
    const before = callArrowDestinations({ ...input, declines }).previousSlot!;
    expect(before.start).toBe('11:00');
    expect(callArrowDestinations({ ...input, declines, slot: before }).nextSlot).toMatchObject(noon);
    expect(callArrowDestinations({ ...input, declines, patientId: 'ege' }).previousSlot?.start).toBe('11:30');
  });

  it('restores an eligible time including a manually chosen time outside the suggestions grid', () => {
    const input = request();
    const choice = { ...noon, start: '12:05', end: '12:35' };
    const nextDay = callArrowDestinations({ ...input, slot: choice }).nextDay!;
    expect(nextDay.date).toBe(tuesday);
    const back = callArrowDestinations({ ...input, slot: nextDay, remembered: new Map([[monday, choice]]) });
    expect(back.previousDay).toMatchObject(choice);
    expect(input.declines).toEqual([]);
  });

  it('revalidates remembered visits against duration, busy calendar intervals and day refusals', () => {
    const input = { ...request(), slot: tuesdayMorning, remembered: new Map([[monday, noon]]) };
    const search = { now: new Date('2026-12-04T14:00:00'), events: [{
      id: 'test-event', eventId: 'test-event', title: '', calendar: '', ignored: false, allDay: false,
      begin: localTimestamp(monday, '11:45'), end: localTimestamp(monday, '13:00'),
    }] };
    const blocked = callArrowDestinations({ ...input, search }).previousDay!;
    expect(blocked.date).toBe(monday);
    expect(blocked.end <= '11:45' || blocked.start >= '13:00').toBe(true);
    const longer = callArrowDestinations({ ...input, duration: 60 }).previousDay!;
    expect(localTimestamp(monday, longer.end) - localTimestamp(monday, longer.start)).toBe(3_600_000);
    const declined = callArrowDestinations({ ...input, declines: [{ patientId: 'lara', date: monday }] });
    expect(declined.previousDay?.date).toBe('2026-12-04');
  });

  it('prefers an undisturbed active draft on a first visit but still exposes guarded slots on constrained dates', () => {
    const input = { ...request(), patientId: 'deniz', slot: tuesdayMorning };
    expect(callArrowDestinations(input).previousDay).toMatchObject({ date: monday, start: '10:30', impact: { laterDay: 0 } });
    input.records.hoursOverrides.push({ date: monday, windows: [{ start: '09:00', end: '10:30' }] });
    const guarded = callArrowDestinations({ ...input, records: { ...input.records } }).previousDay;
    expect(guarded).toMatchObject({ date: monday, impact: { laterDay: 1, laterDate: 1, unscheduled: 0 } });
  });

  it('distinguishes earlier same-day drafts from delays for each destination before browsing', () => {
    const input = { ...request(), slot: { date: monday, start: '09:00', end: '09:30' } };
    const unaffected = { earlierSameDay: 0, laterSameDay: 0, laterDate: 0, unscheduled: 0, delayed: 0, laterDay: 0 };
    const lara = callArrowDestinations(input);
    // Ege can take Lara's former 09.00 time if she takes his 09.30 time.
    expect(lara.nextSlot?.impact).toEqual({ ...unaffected, earlierSameDay: 1 });
    expect(lara.nextDay?.impact).toEqual(unaffected);
    const deniz = callArrowDestinations({ ...input, patientId: 'deniz' });
    expect(deniz.nextSlot?.impact).toEqual({ ...unaffected, laterSameDay: 1, delayed: 1 });
  });

  it('counts a lost draft separately when the reassignment search has no available day', () => {
    const input = { ...request(), patientId: 'deniz', slot: { date: monday, start: '09:00', end: '09:30' } };
    input.records.hoursOverrides.push({ date: monday, windows: [{ start: '09:00', end: '10:30' }] });
    input.records.timeOff.push({ id: 'closed-after-monday', title: '', from: tuesday, through: '2027-06-01', hours: null });
    expect(callArrowDestinations(input).nextSlot?.impact).toEqual({
      earlierSameDay: 0, laterSameDay: 0, laterDate: 0, unscheduled: 1, delayed: 1, laterDay: 1,
    });
  });
});
