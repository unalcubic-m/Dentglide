import { createContext, useContext } from 'react';
import { daysBetween } from '../domain/dates';
import { t } from '../i18n';

export const GroupedFollowUpsContext = createContext(false);

function pendingLabLabel(days: number) {
  if (days < 0) return t('Awaiting lab work');
  if (days === 0) return t('Awaiting lab work · Tracking started today');
  return t(days === 1 ? 'Awaiting lab work for {count} day' : 'Awaiting lab work for {count} days', { count: days });
}

export function LabWaitLabel({ days }: { days: number }) {
  return useContext(GroupedFollowUpsContext) ? <small>{pendingLabLabel(days)}</small> : null;
}

export function lastVisitLabel(date: string | undefined, today: string) {
  if (!date) return t('No completed appointment on record');
  const days = daysBetween(date, today);
  if (days === 0) return t('Last appointment today');
  return t(days === 1 ? 'Last appointment {count} day ago' : 'Last appointment {count} days ago', { count: days });
}
