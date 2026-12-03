import type { BalancedDraftInput, BalancedDraftResult } from '../domain/balanced-draft';
import type { CalendarPlan } from '../domain/draft-plan';
import { calendarEventsWithBuffer, eventBufferFor } from '../domain/calendar-event-buffer';
import { addDays, localDate } from '../domain/dates';
import type { DeviceCalendarEvent } from '../domain/device-calendar';
import { readCalendar, type CalendarRead } from '../storage/device-calendar';

type Calculation = { baseline: CalendarPlan; result: BalancedDraftResult };
type DateRange = { from: string; through: string };
export type CalendarNotice = { state: 'denied' | 'prompt' };

function throughDay(date: string, days: number) {
  const end = addDays(date, days);
  return end.length === 10 ? end : '9999-12-31';
}

export async function calendarCheckedDraft(
  input: BalancedDraftInput, native: boolean, signal: AbortSignal,
  calculate: (input: BalancedDraftInput) => Promise<Calculation>,
  read: (from: string, through: string) => Promise<CalendarRead> = readCalendar,
) {
  const today = localDate(input.now);
  const covered: DateRange[] = [];
  const events = new Map<string, DeviceCalendarEvent>();
  const buffer = eventBufferFor(input.records);
  let notice: CalendarNotice | undefined;

  async function cover(from: string) {
    const through = throughDay(from, 41);
    // A buffered event early the following morning can reach into the final day.
    const result = await read(from, buffer.enabled ? throughDay(through, 1) : through);
    signal.throwIfAborted();
    if (result.state === 'denied' || result.state === 'prompt') {
      notice = { state: result.state };
      events.clear();
    } else if (result.state === 'ready') {
      covered.push({ from, through });
      for (const event of result.events) if (!event.ignored) events.set(event.id, event);
    } else {
      throw new Error('Device calendar could not be checked');
    }
  }

  if (native) await cover(today);
  for (;;) {
    signal.throwIfAborted();
    const previousCount = events.size;
    const { baseline, result } = await calculate({
      ...input, events: calendarEventsWithBuffer([...events.values()], buffer.enabled ? buffer.minutes : 0),
    });
    if (!native || notice) return { plan: result.plan, notice };
    // Verify both the original slots (used to measure delay) and the chosen slots.
    // Fetch additional windows wherever the draft reaches, including after long clinic closures.
    const days = new Set([...baseline.entries, ...result.plan.entries].flatMap(entry => entry.suggestion ? [entry.suggestion.date] : []));
    for (const date of [...days].sort()) {
      if (covered.some(range => range.from <= date && date <= range.through)) continue;
      await cover(date);
      if (notice) break;
    }
    if (!notice && events.size === previousCount) return { plan: result.plan, notice };
  }
}
