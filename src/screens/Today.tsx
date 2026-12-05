import { getLocale, t } from '../i18n';
import { CalendarBlank, CalendarPlus, CaretDown, CaretRight, Clock, ListChecks, WarningCircle } from '@phosphor-icons/react';
import { useMemo, type ReactNode } from 'react';
import { useCalendarRead, type CalendarDateRange, type DeviceCalendarAccess } from '../components/DeviceCalendarAccess';
import { formatDuration } from '../domain/availability';
import { availabilityAlertDates } from '../domain/availability-settings';
import { getBookingDurations } from '../domain/booking-durations';
import { calendarEventsWithBuffer, eventBufferFor } from '../domain/calendar-event-buffer';
import { availablePatients } from '../domain/opening-patients';
import { declinesByPatient, fitsOpening } from './opening-call-windows';
import { addDays, daysBetween, formatDate, titleDate } from '../domain/dates';
import type { RecordChange, Records, Visit } from '../domain/model';
import { agenda, appointmentOpeningsOn, freeAppointmentWindows, openTasks, planningCandidates, responseReviews, upcomingVisits } from '../domain/workflows';
import { AgendaEmpty, Empty, More, NewVisitLink, PageHeader, path, Pill, Section, VisitList } from '../components/ui';
import { FollowUpList } from '../components/FollowUpList';
import { OutcomeShortcut } from './AppointmentOutcomes';
import { TaskList } from './Tasks';
import { LabCheckShortcut } from './DailyLabCheck';
import { AppointmentsToReview, PatientsToCall } from './TodayFollowUp';

type OpeningFit = { shortestPatientMinutes: number; summary: (duration: number) => string };

function UpcomingOpenings({ records, today, now, readyCount, calendarAccess, fit, merged }: {
  records: Records; today: string; now: Date; readyCount: number; calendarAccess: DeviceCalendarAccess; fit?: OpeningFit; merged: boolean;
}) {
  const dates = useMemo(() => merged ? [today, ...availabilityAlertDates(records, today)] : availabilityAlertDates(records, today),
    [records, today, merged]);
  const buffer = eventBufferFor(records);
  const bufferMinutes = merged && buffer.enabled ? buffer.minutes : 0;
  const ranges = useMemo(() => {
    const batches: CalendarDateRange[] = [];
    for (const date of dates) {
      const batch = batches.at(-1);
      // Android calendar reads are limited to 136 days, including both endpoints.
      const through = bufferMinutes ? addDays(date, 1) : date;
      if (batch && daysBetween(batch.from, through) < 135) batch.through = through;
      else batches.push({ from: date, through });
    }
    return batches;
  }, [dates, bufferMinutes]);
  const calendar = useCalendarRead(calendarAccess, ranges);
  const patients = useMemo(() => merged ? availablePatients(records, now) : [], [merged, records, now]);
  const byPatient = useMemo(() => declinesByPatient(merged ? records.patientDeclines : []), [merged, records.patientDeclines]);
  const events = useMemo(() => calendarEventsWithBuffer(calendar.state === 'ready' ? calendar.events : undefined, bufferMinutes),
    [calendar, bufferMinutes]);
  const openings = useMemo(() => dates.flatMap(date => merged
    ? freeAppointmentWindows(records, date, { now, events }).filter(slot => slot.duration >= Math.min(60, fit?.shortestPatientMinutes ?? 60))
    : appointmentOpeningsOn(records, date, events, fit?.shortestPatientMinutes)), [dates, merged, records, now, events, fit]);
  if (calendar.state === 'loading' || calendar.state === 'error') return null;
  const first = openings[0];
  if (!first && !merged) return null;

  const tomorrow = addDays(today, 1);
  const dateLabel = (date: string) => date === today ? t('Today') : date === tomorrow ? t('Tomorrow') : formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' });
  const tr = getLocale() === 'tr';
  const visitDurations = getBookingDurations(records).presets;
  return <details className={'panel today-openings' + (merged ? ' unified-openings' : '')} open={merged || undefined}>
    <summary>
      <span className="opening-icon"><CalendarPlus aria-hidden size={20} /></span>
      <span>
        <strong>{merged ? (tr ? 'Randevu boşlukları' : 'Appointment openings') : first.date === tomorrow
          ? t('{duration} open tomorrow', { duration: formatDuration(first.duration) })
          : t('{duration} open · {date}', { duration: formatDuration(first.duration), date: dateLabel(first.date) })}</strong>
        {first && <small>{merged && <>{dateLabel(first.date)} · </>}{first.start}–{first.end}{!merged && (fit ? <> · {fit.summary(first.duration)}</> : readyCount > 0 && <> · {t(readyCount === 1
          ? '{count} patient ready to book' : '{count} patients ready to book', { count: readyCount })}</>)}</small>}
      </span>
      <CaretDown className="opening-caret" aria-hidden size={16} />
    </summary>
    <ul aria-label={t('Upcoming appointment openings')}>
      {openings.map(window => {
        const { date, start, end, duration } = window;
        const fits = visitDurations.filter(length => length <= duration).map(formatDuration).join(' / ');
        const count = merged ? patients.filter(row => fitsOpening(window, row.minutes, byPatient.get(row.patient.id) ?? [])).length : 0;
        return <li key={`${date}-${start}`}>
          <a className="small-row" href={path(`/appointments/new?from=today&date=${date}&start=${start}&end=${end}`)}>
            <span><strong>{dateLabel(date)} · {start}–{end}</strong>
              {merged ? <small>{tr ? `Süresi ve müsaitliği uyan ${count} hasta`
                : `${count} ${count === 1 ? 'patient fits' : 'patients fit'} at the estimated duration`}</small>
                : <>{fit && <small>{fit.summary(duration)}</small>}
                  {fits && <small>{t('Fits {duration}', { duration: fits })}</small>}</>}</span>
            <Pill tone="green">{formatDuration(duration)}</Pill>
            <CaretRight aria-hidden />
          </a>
        </li>;
      })}
    </ul>
    {!first && <Empty>{tr ? 'Bu tarihlerde boşluk yok.' : 'No openings on these dates.'}</Empty>}
    <div className="opening-actions">
      <More to="/planning">{t('View ready-to-book patients')}</More>
      <More to="/data/availability?from=today">{t('Settings')}</More>
      {(calendar.state === 'prompt' || calendar.state === 'denied') && <small>{t('Based on the Dentglide calendar.')}</small>}
    </div>
  </details>;
}

export default function Today({ records, today, now, outstanding, calendarAccess, save, summarizeOpenings, openingList, mergedOpenings = false }: {
  records: Records; today: string; now: Date; outstanding: Visit[]; calendarAccess: DeviceCalendarAccess; save: (change: RecordChange) => Promise<void>;
  summarizeOpenings?: (records: Records, now: Date) => OpeningFit;
  openingList?: ReactNode;
  mergedOpenings?: boolean;
}) {
  const fit = useMemo(() => summarizeOpenings?.(records, now), [summarizeOpenings, records, now]);
  const visits = agenda(records, today);
  const count = visits.filter(item => item.kind === 'Visit' && !['Cancelled', 'Postponed'].includes(item.status)).length;
  const ready = planningCandidates(records, today);
  const tasks = openTasks(records.tasks);
  const waits = responseReviews(records, today);
  const pendingOutcomeIds = new Set(outstanding.filter(visit => visit.date === today).map(visit => visit.id));
  const upcoming = upcomingVisits(records, today, now).filter(item => item.date > today).slice(0, 3);
  return <>
    <div className="today-overview">
      <PageHeader title={t('Today')} subtitle={titleDate(today)} action={<NewVisitLink to="/appointments/new?from=today" />} />
      <div className="overview-tiles">
        {([
          { label: 'Visits today', count, icon: CalendarBlank, to: '/calendar' },
          { label: 'Ready to book', count: ready.length, icon: ListChecks, to: '/planning' },
          { label: 'Need attention', count: tasks.length, icon: WarningCircle, to: '/attention' },
        ] as const).map(({ label, count, icon: IconComponent, to }) => <a className="metric" href={path(to)} key={to}>
          <div className="metric-icon"><IconComponent aria-hidden /></div>
          <strong>{count}</strong><span>{t(label)}</span>
        </a>)}
      </div>
    </div>
    <AppointmentsToReview records={records} today={today} />
    <PatientsToCall records={records} today={today} now={now} />
    <LabCheckShortcut records={records} today={today} />
    <OutcomeShortcut visits={outstanding} today={today} />
    {openingList ?? <UpcomingOpenings records={records} today={today} now={now} readyCount={ready.length} calendarAccess={calendarAccess} fit={fit} merged={mergedOpenings} />}
    <div className="today-columns">
      <div>
        <Section className="today-agenda" title={t('Today’s agenda')} action={<More to="/calendar">{t('Calendar')}</More>}>
          {visits.length ? <VisitList records={records} visits={visits} alerts from="today" pendingOutcomeIds={pendingOutcomeIds} />
            : <AgendaEmpty>{t('No visits or blocked time today.')}</AgendaEmpty>}
        </Section>
        <TaskList tasks={records.tasks} patients={records.patients} today={today} save={save} from="today" />
        <Section title={t('Upcoming visits')}>
          {upcoming.length ? <VisitList records={records} visits={upcoming} dates from="today" /> : <Empty>{t('No upcoming visits after today.')}</Empty>}
        </Section>
      </div>
      <div>
        {waits.length > 0 && <details className="panel today-follow-ups">
          <summary>
            <span className="compact-row-icon"><Clock size={18} aria-hidden /></span>
            <strong>{t('Follow-ups')}</strong>
            <Pill>{waits.length}</Pill>
            <CaretDown className="opening-caret" size={16} aria-hidden />
          </summary>
          <FollowUpList patients={records.patients} appointments={records.appointments} today={today} waits={waits} save={save} from="today" />
          <div className="today-follow-ups-footer"><More to="/work?view=responses">{t('All follow-ups')}</More></div>
        </details>}
        {!tasks.length && !waits.length && !outstanding.length && <Section title={t('Needs attention')}>
          <div className="panel"><Empty>{t('No items need attention.')}</Empty></div>
        </Section>}
        <Section title={t('Ready to book')} action={<More to="/planning">{t('Planning')}</More>}>
          <div className="panel">
            {ready.slice(0, 3).map(({ patient }) => <a className="small-row" key={patient.id} href={path(`/patients/${patient.id}`)}>
              <span><strong>{patient.name}</strong>{patient.nextAction && <small>{patient.nextAction}</small>}</span>
              <Pill tone={patient.priority === 'Normal' ? 'neutral' : 'amber'}>{t(patient.priority)}</Pill>
            </a>)}
            {ready.length === 0 && <Empty>{t('No patients ready to book.')}</Empty>}
          </div>
        </Section>
      </div>
    </div>
  </>;
}
