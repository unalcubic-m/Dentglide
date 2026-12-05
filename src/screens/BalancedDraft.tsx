import { CalendarPlus, CaretRight } from '@phosphor-icons/react';
import { Fragment } from 'react';
import { LabWaitLabel } from '../components/FollowUpDisplay';
import { path, PatientAssignmentDate, Pill } from '../components/ui';
import type { BalancedDraftState } from '../components/useBalancedDraft';
import { formatDate } from '../domain/dates';
import { balancedDraftBookingRoute } from '../domain/draft-booking';
import { groupOrder, type PlanEntry, type CalendarPlan, type Group } from '../domain/draft-plan';
import { activeWaits } from '../domain/draft-scoring';
import { getLocale, t, type Message } from '../i18n';
import './balanced-draft.css';

const groupHeadings = {
  ready: 'Ready to book', lab: 'Active · Waiting for lab work', task: 'Active · Blocking task',
  other: 'Active · Other waits', assigned: 'Assigned · Ready to book', 'assigned-blocked': 'Assigned · Waiting',
  reply: 'Waiting for patient reply',
} as const satisfies Record<Group, Message>;

export function draftKind(entry: PlanEntry) {
  if (entry.holds.length) return 'reserved';
  return entry.patient.status === 'Assigned' ? 'first' : 'ready';
}

export function draftLabel(entry: PlanEntry) {
  if (entry.holds.length) return t('Provisional slot · Blocker pending');
  return t(entry.patient.status === 'Assigned' ? 'First appointment draft' : 'Suggested appointment');
}

export function DraftStatus({ draft }: { draft: BalancedDraftState }) {
  if (draft.status === 'error') return <div className="draft-status" role="alert">
    {t('The balanced draft could not be calculated.')} <button type="button" className="text-button" onClick={draft.retry}>{t('Retry')}</button>
  </div>;
  if (draft.status === 'loading') return <p className="draft-status" role="status">{t('Calculating the balanced draft…')}</p>;
  return null;
}

export function DraftMetrics({ plan }: { plan: CalendarPlan }) {
  const { total, waits } = activeWaits(plan);
  if (!waits.length) return null;
  const average = (total / waits.length).toLocaleString(getLocale(), { maximumFractionDigits: 1 });
  return <p>{t('Longest Active interval: {longest} days · Average: {average} days', { longest: waits[0].gap, average })}</p>;
}

export function SuggestedVisitLink({ entry, from = 'planning' }: { entry: PlanEntry; from?: 'planning' | 'calendar' }) {
  const slot = entry.suggestion;
  if (!slot) return null;
  return <a className="draft-slot-link" data-kind={draftKind(entry)} href={path(balancedDraftBookingRoute(entry.patient.id, slot, from))}
    aria-label={t('Open suggested appointment for {name}, {date}, {time}', { name: entry.patient.name, date: formatDate(slot.date), time: slot.start + '–' + slot.end })}>
    <CalendarPlus size={18} aria-hidden /><span><strong>{from === 'calendar'
      ? entry.patient.name : <time dateTime={slot.date}>{formatDate(slot.date)}</time>} · {slot.start}–{slot.end}</strong>
      <small>{draftLabel(entry)} · {t('{minutes} min', { minutes: entry.duration })}</small></span><CaretRight size={16} aria-hidden />
  </a>;
}

export function DraftGroups({ plan }: { plan: CalendarPlan }) {
  return <>{groupOrder.filter(group => group !== 'ready' && plan.groups[group].length > 0).map(group => {
    const entries = plan.groups[group];
    return <section className="draft-group section" key={group} aria-labelledby={'draft-' + group}>
      <div className="section-heading"><h3 id={'draft-' + group}>{t(groupHeadings[group])}</h3><Pill>{entries.length}</Pill></div>
      <ul className="panel compact-list">{entries.map(entry => {
        const { patient } = entry;
        return <li className="draft-group-row" key={patient.id}>
          <a className="draft-profile" href={path('/patients/' + patient.id)}
            aria-label={t('Open profile for {name}', { name: patient.name })}>
            <strong>{patient.name}</strong><CaretRight size={16} aria-hidden />
          </a>
          {patient.status === 'Assigned' && <small><PatientAssignmentDate assignedOn={patient.assignedOn} /></small>}
          {entry.purpose && <small>{entry.purpose}</small>}
          {entry.holds.map((hold, index) => <Fragment key={index}>
            <small>{hold.title}</small>
            {hold.type === 'lab' && hold.waitingDays !== undefined && <LabWaitLabel days={hold.waitingDays} />}
          </Fragment>)}
          {entry.suggestion ? <SuggestedVisitLink entry={entry} /> : group !== 'reply' &&
            <small>{t('No suitable draft slot')}</small>}
        </li>;
      })}</ul>
    </section>;
  })}</>;
}
