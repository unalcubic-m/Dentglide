import { CalendarPlus, CaretDown, CaretRight } from '@phosphor-icons/react';
import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import { useDeviceCalendarAccess } from '../../src/components/DeviceCalendarAccess';
import { ButtonLink, More, PageHeader, Pill } from '../../src/components/ui';
import { formatDuration } from '../../src/domain/availability';
import { formatDate, minutes } from '../../src/domain/dates';
import { slotSchema, type Records, type Slot } from '../../src/domain/model';
import { summarizeOpenings } from '../../src/domain/opening-patients';
import { outstandingVisits } from '../../src/domain/workflows';
import { getLocale, subscribeLocale, t } from '../../src/i18n';
import { readRoute } from '../../src/navigation';
import Today from '../../src/screens/Today';
import type { AppointmentPlanningTools } from '../../src/screens/PlannedAppointmentForm';
import { PreviewShell } from '../PreviewShell';
import MergedCall from './MergedCall';
import PatientCallPanel from './PatientCallPanel';
import PatientTimeNavigation from './PatientTimeNavigation';
import { reviseCallDraft } from './patient-call-model';
import { demoDate, listWindows } from './merged-model';
import { bookMerged, declineMerged, getMergedSnapshot, mergedRepository, subscribeMerged, undoMerged } from './merged-store';
import { TrialSettings } from './TrialSettings';
import '../../src/theme.css';
import './mockup.css';
import './merged-home.css';

const demoNow = new Date(demoDate + 'T13:00:00');
const dateLabel = (date: string) => date === demoDate ? t('Today') : formatDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
const duration = (slot: Slot) => minutes(slot.end) - minutes(slot.start);

function OpeningsList({ records }: { records: Records }) {
  const windows = useMemo(() => listWindows(records), [records]);
  const fit = useMemo(() => summarizeOpenings(records, demoNow), [records]);
  const first = windows[0];
  const label = getLocale() === 'tr' ? 'Randevu boşlukları' : 'Appointment openings';
  return <details className="panel today-openings merged-openings" open>
    <summary><span className="opening-icon"><CalendarPlus size={20} aria-hidden /></span>
      <span><strong>{label}</strong>{first && <small className="merged-nearest">{dateLabel(first.date)} · {first.start}–{first.end}</small>}</span>
      <CaretDown className="opening-caret" size={18} aria-hidden />
    </summary>
    {first ? <ul aria-label={label}>{windows.map(slot => {
      const params = new URLSearchParams({ date: slot.date, start: slot.start, end: slot.end });
      return <li key={slot.date + slot.start}>
        <a className="small-row" href={'#/today/opening?' + params}>
          <span><strong>{dateLabel(slot.date)} · {slot.start}–{slot.end}</strong><small>{fit.summary(duration(slot))}</small></span>
          <Pill tone="green">{formatDuration(duration(slot))}</Pill><CaretRight size={16} aria-hidden />
        </a>
      </li>;
    })}</ul> : <p className="empty">{getLocale() === 'tr' ? 'Bu tarihlerde boşluk yok.' : 'No openings on these dates.'}</p>}
    <div className="opening-actions"><More to="/planning">{t('View ready-to-book patients')}</More>
      <More to="/data/availability?from=today">{t('Settings')}</More></div>
  </details>;
}

function TrialToday({ records }: { records: Records }) {
  const calendarAccess = useDeviceCalendarAccess(false);
  return <Today records={records} today={demoDate} now={demoNow} outstanding={outstandingVisits(records, demoNow)}
    calendarAccess={calendarAccess} save={async change => { await mergedRepository.update(change); }}
    openingList={<OpeningsList records={records} />} />;
}

function subscribeRoute(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

function MergedTrial() {
  const route = useSyncExternalStore(subscribeRoute, readRoute);
  const snapshot = useSyncExternalStore(subscribeMerged, getMergedSnapshot);
  const planningTools = useMemo<AppointmentPlanningTools>(() => ({
    adjustDraft: (records, plan) => reviseCallDraft(records, snapshot.declines, plan),
    TimePanel: PatientCallPanel,
    Navigation: PatientTimeNavigation,
  }), [snapshot.declines]);
  const locale = useSyncExternalStore(subscribeLocale, getLocale);
  useLayoutEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const [pathname, search] = route.split('?');
  if (pathname === '/today') return <PreviewShell tab="today"><TrialToday records={snapshot.records} /></PreviewShell>;
  const params = new URLSearchParams(search);
  const fromCalendar = params.get('from') === 'calendar' && params.get('opening') === '1';
  const fromToday = params.get('from') === 'today' && params.has('start');
  if (pathname === '/today/opening' || (pathname === '/appointments/new' && (fromCalendar || fromToday) && params.get('kind') !== 'block')) {
    const parsed = slotSchema.safeParse({ date: params.get('date'), start: params.get('start'), end: params.get('end') });
    const slot = parsed.success && parsed.data.start < parsed.data.end ? parsed.data : undefined;
    const back = fromCalendar && slot ? '/calendar?date=' + slot.date : '/today';
    return <PreviewShell tab={fromCalendar ? 'calendar' : 'today'}>
      {slot ? <MergedCall key={route} slot={slot} back={back} records={snapshot.records} declines={snapshot.declines}
        onBook={bookMerged} onDecline={declineMerged} message={snapshot.feedback} onUndo={snapshot.undo ? undoMerged : undefined} />
        : <><PageHeader title={t('Page unavailable')} back="/today" /><ButtonLink to="/today">{t('Go to Today')}</ButtonLink></>}
    </PreviewShell>;
  }
  return <App repository={mergedRepository} appointmentPlanning planningTools={planningTools} dataPanel={TrialSettings} />;
}

createRoot(document.getElementById('root')!).render(<MergedTrial />);
