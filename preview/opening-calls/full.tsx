import { CalendarPlus, CaretRight } from '@phosphor-icons/react';
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import { getLocale, subscribeLocale } from '../../src/i18n';
import { readRoute } from '../../src/navigation';
import { TrialSettings } from './TrialSettings';
import { PreviewShell } from '../PreviewShell';
import { fullRepository, syncCallRecords } from './full-fixture';
import { CallMockup, fullCallKey, readCallDemo } from './mockup';
import { availableTimes, date, dayLabel, endTime } from './scenario';

function subscribeRoute(notify: () => void) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}

// Keep the trial entry next to the real Today metrics, including when records finish loading.
function TodayOpening() {
  const [overview, setOverview] = useState<Element | null>(null);
  useLayoutEffect(() => {
    const observer = new MutationObserver(attach);
    function attach() {
      const element = document.querySelector('.today-overview');
      if (element) { setOverview(element); observer.disconnect(); }
    }
    observer.observe(document.getElementById('root')!, { childList: true, subtree: true });
    attach();
    return () => observer.disconnect();
  }, []);
  if (!overview) return null;
  const { data, opening } = readCallDemo(fullCallKey).screen;
  const available = availableTimes(data);
  const time = available.includes(opening) ? opening : available[0];
  const href = '#/today/opening' + (time && time !== opening ? '?start=' + time : '');
  return createPortal(<a className="panel call-entry" href={href}>
    <span className="opening-icon"><CalendarPlus size={22} aria-hidden /></span>
    <span><strong>Boşluk doldurma</strong>
      <small>{time ? `${dayLabel} · ${time}–${endTime(time)} · 30 dk` : 'Görüşmeleri ve kaydedilen randevuları gör'}</small></span>
    <CaretRight size={18} aria-hidden />
  </a>, overview);
}

function FullMockup() {
  const route = useSyncExternalStore(subscribeRoute, readRoute);
  const locale = useSyncExternalStore(subscribeLocale, getLocale);
  useLayoutEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const [pathname, query] = route.split('?');
  const params = new URLSearchParams(query);
  const start = params.get('start');
  const fromCalendar = params.get('from') === 'calendar' && params.get('opening') === '1';
  const fromToday = params.get('from') === 'today';
  const available = availableTimes(readCallDemo(fullCallKey).screen.data);
  const selected = start && available.includes(start) ? start : undefined;
  const fixtureOpening = pathname === '/appointments/new' && (fromToday || fromCalendar)
    && params.get('date') === date && selected && params.get('end') === endTime(selected);
  if (pathname === '/today/opening' || fixtureOpening) {
    const calendar = fixtureOpening && fromCalendar;
    return <PreviewShell tab={calendar ? 'calendar' : 'today'}>
      <CallMockup key={route} back={calendar ? '/calendar?date=' + date : '/today'}
        entryTime={selected} onScenarioChange={syncCallRecords} />
    </PreviewShell>;
  }

  return <>
    <App repository={fullRepository} appointmentPlanning dataPanel={TrialSettings} />
    {pathname === '/today' && <TodayOpening />}
  </>;
}

createRoot(document.getElementById('root')!).render(<FullMockup />);
