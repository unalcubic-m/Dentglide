import { describe, expect, it, vi } from 'vitest';
import { computeBalancedDraft, type BalancedDraftInput } from '../src/domain/balanced-draft';
import type { CalendarPlan } from '../src/domain/draft-plan';
import { calendarRange, localTimestamp, type DeviceCalendarEvent } from '../src/domain/device-calendar';
import { addDays } from '../src/domain/dates';
import { emptyRecords, type Records } from '../src/domain/model';
import { calendarCheckedDraft } from '../src/platform/calendar-checked-draft';
import type { CalendarRead } from '../src/storage/device-calendar';

const today = '2026-12-04';
const now = new Date(2026, 11, 4, 10);

function clinic(dates: Records['hoursOverrides']): BalancedDraftInput {
  const records: Records = { ...emptyRecords(), workingHours: [], hoursOverrides: dates, patients: [{
    id: 'patient', name: 'Patient', status: 'Active', createdOn: today, priority: 'Normal', priorityNote: '',
    email: '', phone: '', summary: '', nextAction: '',
  }] };
  return { records, now };
}

async function calculate(input: BalancedDraftInput) {
  const original: CalendarPlan[] = [];
  const result = computeBalancedDraft(input, baseline => original.push(baseline));
  return { baseline: original[0], result };
}

function deviceRead(event: DeviceCalendarEvent) {
  return vi.fn(async (from: string, through: string): Promise<CalendarRead> => {
    const { from: start, until } = calendarRange(from, through);
    return { state: 'ready', events: event.begin < until && event.end > start ? [event] : [] };
  });
}

const busy = (begin: number, end: number): DeviceCalendarEvent => ({
  id: 'busy', eventId: 'busy', ignored: false, allDay: false, title: 'Busy', calendar: 'Office', begin, end,
});
const hours = (date: string, start = '09:00', end = '10:30') => ({ date, windows: [{ start, end }] });

describe('Native balanced draft device availability', () => {
  it('checks late proposals beyond the first range and recalculates with newly discovered events', async () => {
    const late = addDays(today, 93);
    const later = addDays(late, 2);
    const input = clinic([hours(late), hours(later)]);
    const read = deviceRead(busy(localTimestamp(late, '09:00'), localTimestamp(late, '10:30')));
    const build = vi.fn(calculate);
    const { plan, notice } = await calendarCheckedDraft(input, true, new AbortController().signal, build, read);
    expect(plan.entries[0].suggestion?.date).toBe(later);
    expect(notice).toBeUndefined();
    expect(read.mock.calls.map(([from]) => from)).toEqual([today, late]);
    expect(build.mock.calls.map(([data]) => data.events?.length)).toEqual([0, 1]);
  });

  it('checks tomorrow’s early event when its buffer reaches the last evening in the calendar range', async () => {
    const lastEvening = addDays(today, 41);
    const nextDay = addDays(lastEvening, 1);
    const input = clinic([hours(lastEvening, '22:00', '23:59'), hours(nextDay)]);
    input.records.calendarEventBuffer = { enabled: true, minutes: 60 };
    const read = deviceRead(busy(localTimestamp(nextDay, '00:05'), localTimestamp(nextDay, '00:20')));
    const { plan } = await calendarCheckedDraft(input, true, new AbortController().signal, calculate, read);
    expect(read.mock.calls[0]).toEqual([today, nextDay]);
    expect(plan.entries[0].suggestion).toMatchObject({ date: nextDay, start: '09:00' });
  });

  it.each(['denied', 'prompt'] as const)('reports %s access and produces an app-only plan', async state => {
    const next = addDays(today, 2);
    const input = clinic([hours(next)]);
    const { plan, notice } = await calendarCheckedDraft(input, true, new AbortController().signal, calculate, async () => ({ state }));
    expect(plan.entries[0].suggestion?.date).toBe(next);
    expect(notice?.state).toBe(state);
  });

  it('rejects a late calendar-read error', async () => {
    const input = clinic([hours(addDays(today, 93))]);
    await expect(calendarCheckedDraft(input, true, new AbortController().signal, calculate,
      async from => from === today ? { state: 'ready', events: [] } : { state: 'error' }))
      .rejects.toThrow('Device calendar could not be checked');
  });
});
