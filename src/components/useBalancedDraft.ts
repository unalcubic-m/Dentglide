import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BalancedDraftInput, BalancedDraftMessage, BalancedDraftResult } from '../domain/balanced-draft';
import type { CalendarPlan, Estimates } from '../domain/draft-plan';
import { localTimestamp } from '../domain/device-calendar';
import { clockTime, localDate } from '../domain/dates';
import type { Records } from '../domain/model';
import { calendarCheckedDraft, type CalendarNotice } from '../platform/calendar-checked-draft';
import type { DeviceCalendarAccess } from './DeviceCalendarAccess';

export type BalancedDraftState = {
  status: 'loading' | 'ready' | 'error'; plan?: CalendarPlan; calendarNotice?: CalendarNotice; retry: () => void;
};
export type AdjustDraft = (records: Records, plan: CalendarPlan) => CalendarPlan;

function calculateInWorker(input: BalancedDraftInput, signal: AbortSignal) {
  return new Promise<{ baseline: CalendarPlan; result: BalancedDraftResult }>((resolve, reject) => {
    signal.throwIfAborted();
    const worker = new Worker(new URL('../domain/balanced-draft.worker.ts', import.meta.url), { type: 'module' });
    let baseline: CalendarPlan | undefined;
    function close() {
      worker.terminate();
      signal.removeEventListener('abort', abort);
    }
    function abort() {
      close();
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<BalancedDraftMessage>) => {
      if (data.type === 'initial') {
        baseline = data.plan;
        return;
      }
      close();
      if (data.type === 'complete' && baseline) resolve({ baseline, result: data });
      else reject(new Error('Draft calculation failed'));
    };
    worker.onerror = worker.onmessageerror = () => {
      close();
      reject(new Error('Draft worker failed'));
    };
    worker.postMessage(input);
  });
}

export function useBalancedDraft(records: Records | undefined, now: Date, access: DeviceCalendarAccess, enabled: boolean,
  estimates?: Estimates, useDurationDefaults = false, adjustDraft?: AdjustDraft): BalancedDraftState {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(previous => previous + 1), []);
  const today = localDate(now);
  const time = clockTime(now.getHours() * 60 + now.getMinutes());
  const lastEnd = records?.appointments.reduce((last, visit) => visit.kind === 'Visit' && visit.status === 'Scheduled'
    && visit.date === today && visit.end <= time && visit.end > last ? visit.end : last, '00:00');
  // The projected slots start tomorrow. Within today only a visit crossing its end can affect eligibility.
  const request = useMemo(() => ({ records, estimates, useDurationDefaults, now: new Date(localTimestamp(today, lastEnd)), native: access.enabled }),
    [records, estimates, useDurationDefaults, today, lastEnd, access.enabled, access.revision, attempt]);
  const [saved, setSaved] = useState<{ request: typeof request; state: Omit<BalancedDraftState, 'retry'> }>();
  const snapshot = saved?.request === request ? saved.state : undefined;
  const finished = !!snapshot;

  useEffect(() => {
    if (!enabled || !request.records || (request.native && !access.ready) || finished) return;
    const controller = new AbortController();
    const { signal } = controller;
    void calendarCheckedDraft({ records: request.records, now: request.now, estimates: request.estimates, useDurationDefaults: request.useDurationDefaults }, request.native, signal,
      input => calculateInWorker(input, signal)).then(({ plan, notice }) => {
      if (!signal.aborted) setSaved({ request, state: { status: 'ready', plan, calendarNotice: notice } });
    }).catch(() => {
      if (!signal.aborted) setSaved({ request, state: { status: 'error' } });
    });
    return () => controller.abort();
  }, [enabled, request, access.ready, finished]);
  const plan = snapshot?.plan;
  const adjusted = useMemo(() => records && plan && adjustDraft ? adjustDraft(records, plan) : plan, [records, plan, adjustDraft]);
  return { ...(snapshot ?? { status: 'loading' as const }), plan: adjusted, retry };
}
