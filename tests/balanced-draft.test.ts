import { describe, expect, it } from 'vitest';
import { computeBalancedDraft } from '../src/domain/balanced-draft';
import { calendarConflicts, localTimestamp, type DeviceCalendarEvent } from '../src/domain/device-calendar';
import { buildPlan, type CalendarPlan } from '../src/domain/draft-plan';
import { draftScores, requiredDelay, scheduledActiveSlots } from '../src/domain/draft-scoring';
import { emptyRecords, type Patient, type Records } from '../src/domain/model';

const now = new Date(2026, 11, 4, 10);
function patient(id: string, status: Patient['status'] = 'Active', minutes = 90): Patient {
  return { id, name: id, status, createdOn: '2026-11-01', priority: 'Normal', priorityNote: '',
    email: '', phone: '', summary: '', nextAction: '', initialNextSession: { purpose: 'Control', durationMinutes: minutes } };
}
function lab(id: string): Records['waits'][number] {
  return { id: 'lab-' + id, patientId: id, title: 'Lab', type: 'Laboratory return', status: 'Waiting', startedOn: '2026-11-05',
    reviewOn: null, endedOn: null, blocks: true, notes: '' };
}
const weekly = [1, 2, 3, 4, 5].map(day => ({ day, start: '09:00', end: '12:00' }));
function event(from: string, through: string): DeviceCalendarEvent {
  return { id: 'event', eventId: 'event', calendar: 'Clinic', title: 'Busy', begin: localTimestamp(from), end: localTimestamp(through),
    ignored: false, allDay: false };
}

describe('Balanced draft', () => {
  it('places a large Aktif queue deterministically beyond two weeks and keeps Atanan and reply rules', () => {
    const waiting = Array.from({ length: 27 }, (_, i) => patient('Lab ' + i, 'Active', i % 3 === 0 ? 180 : 90));
    waiting[0].priority = 'Extra urgent';
    const records: Records = { ...emptyRecords(), workingHours: weekly,
      patients: [patient('ready'), ...waiting, patient('assigned', 'Assigned'), patient('reply')],
      waits: [...waiting.map(({ id }) => lab(id)), { ...lab('reply'), type: 'Patient reply' }] };
    const busy = event('2026-12-08', '2026-12-10');
    const params = { records, now, events: [busy] };
    let first: CalendarPlan | undefined;
    const { plan, exhaustive, orders } = computeBalancedDraft(params, baseline => { first = baseline; });
    expect(exhaustive).toBe(false);
    expect(orders).toBeGreaterThan(1);
    expect(plan.groups.ready[0].suggestion?.date).toBe('2026-12-07');
    expect(plan.groups.assigned[0].suggestion?.date).toBe('2026-12-07');
    expect(plan.groups.reply[0].suggestion).toBeUndefined();
    expect(plan.groups.lab).toHaveLength(27);
    expect(plan.groups.lab.every(entry => entry.suggestion && entry.suggestion.date > '2026-12-07' && entry.protectsCapacity)).toBe(true);
    expect(plan.groups.lab.some(entry => entry.suggestion!.date > plan.fillThrough)).toBe(true);
    const original = scheduledActiveSlots(first!);
    expect(requiredDelay(plan, original)).toBeLessThan(Infinity);
    const slots = plan.entries.flatMap(entry => entry.suggestion ? [entry.suggestion] : [])
      .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    slots.forEach((slot, i) => {
      expect(calendarConflicts(slot, [busy])).toHaveLength(0);
      if (slots[i - 1]?.date === slot.date) expect(slots[i - 1].end <= slot.start).toBe(true);
    });
    expect(computeBalancedDraft(params).plan.entries).toEqual(plan.entries);
    const baselineScore = draftScores(first!, 0).worstThenMean;
    const score = draftScores(plan, requiredDelay(plan, original)).worstThenMean;
    const difference = score.findIndex((value, i) => value !== baselineScore[i]);
    expect(difference < 0 || score[difference] < baselineScore[difference]).toBe(true);
  });

  it('finds an opening after a long device event and disregards an ignored event', () => {
    const records: Records = { ...emptyRecords(), workingHours: weekly, patients: [patient('one')] };
    const busy = event('2026-12-04', '2027-03-02');
    expect(computeBalancedDraft({ records, now, events: [busy] }).plan.entries[0].suggestion?.date).toBe('2027-03-02');
    expect(computeBalancedDraft({ records, now, events: [{ ...busy, ignored: true }] }).plan.entries[0].suggestion?.date)
      .toBe('2026-12-07');
  });

  it('uses confirmed treatment dates only after every relevant Aktif patient has one', () => {
    const patients = [patient('A'), patient('B'), patient('Assigned', 'Assigned')];
    patients[1].confirmedTreatmentStartOn = '2025-11-01';
    const records: Records = { ...emptyRecords(), workingHours: weekly, patients };
    expect(computeBalancedDraft({ records, now }).plan.usesTreatmentDates).toBe(false);
    patients[0].confirmedTreatmentStartOn = '2026-12-01';
    const { plan } = computeBalancedDraft({ records, now });
    expect(plan.usesTreatmentDates).toBe(true);
    expect(plan.groups.ready[0].patient.id).toBe('B');
  });

  it('bounds the search for eight distinct session lengths and keeps every patient and the baseline quality', () => {
    const patients = Array.from({ length: 8 }, (_, i) => patient('Lab ' + i, 'Active', 15 * (i + 1)));
    patients[7].priority = 'Extra urgent';
    const records = { ...emptyRecords(), workingHours: weekly, patients, waits: patients.map(p => lab(p.id)) };
    const baseline = buildPlan(records, {}, now);
    const initial = scheduledActiveSlots(baseline);
    const { plan, orders, exhaustive } = computeBalancedDraft({ records, now });
    expect(exhaustive).toBe(false);
    expect(orders).toBeLessThanOrEqual(512);
    expect(scheduledActiveSlots(plan).size).toBe(8);
    const delay = requiredDelay(plan, initial);
    expect(Number.isFinite(delay)).toBe(true);
    const best = draftScores(plan, delay).worstThenMean;
    const first = draftScores(baseline, 0).worstThenMean;
    const difference = best.findIndex((value, index) => value !== first[index]);
    expect(difference < 0 || best[difference] < first[difference]).toBe(true);
  });

  it('still checks every patient order when seven patients share just two session lengths', () => {
    const patients = Array.from({ length: 7 }, (_, i) => patient('Lab ' + i, 'Active', i === 0 ? 180 : 90));
    const records = { ...emptyRecords(), workingHours: weekly, patients, waits: patients.map(p => lab(p.id)) };
    const { exhaustive, orders } = computeBalancedDraft({ records, now });
    expect(exhaustive).toBe(true);
    expect(orders).toBe(5040);
  });

  it('checks every small queue order and matches a full rebuild, including mixed priorities and durations', () => {
    const patients = [patient('A'), patient('B', 'Active', 180), patient('C'), patient('D')];
    patients[1].priority = 'Urgent';
    patients[2].priority = 'Extra urgent';
    patients[2].createdOn = '2026-11-20';
    patients[3].createdOn = '2026-10-09';
    const records: Records = { ...emptyRecords(), workingHours: weekly, patients, waits: patients.map(p => lab(p.id)) };
    const baseline = buildPlan(records, {}, now);
    const initial = scheduledActiveSlots(baseline);
    const { plan, orders, exhaustive } = computeBalancedDraft({ records, now });
    expect(exhaustive).toBe(true);
    expect(orders).toBe(24);
    const actual = draftScores(plan, requiredDelay(plan, initial)).worstThenMean;
    function check(order: string[], remaining: string[]) {
      if (remaining.length) {
        for (const id of remaining) check([...order, id], remaining.filter(item => item !== id));
        return;
      }
      const candidate = buildPlan(records, {}, now, undefined, order);
      const delay = requiredDelay(candidate, initial);
      if (!Number.isFinite(delay)) return;
      const expected = draftScores(candidate, delay).worstThenMean;
      const difference = actual.findIndex((value, index) => value !== expected[index]);
      expect(difference < 0 || actual[difference] < expected[difference]).toBe(true);
    }
    check([], patients.map(p => p.id));
  });
});
