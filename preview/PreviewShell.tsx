import { CalendarBlank, ClipboardText, ListChecks, ShieldCheck, SquaresFour, UsersThree } from '@phosphor-icons/react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Brand } from '../src/App';
import { path } from '../src/components/ui';
import { t } from '../src/i18n';
import { restoreScrollPosition, useAppRoute } from '../src/navigation';

const tabs = [
  ['today', 'Today', SquaresFour], ['patients', 'Patients', UsersThree], ['calendar', 'Calendar', CalendarBlank],
  ['planning', 'Planning', ListChecks], ['work', 'Work', ClipboardText],
] as const;

export function PreviewShell({ tab, children }: { tab: typeof tabs[number][0]; children: ReactNode }) {
  const route = useAppRoute();
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    restoreScrollPosition();
    const heading = main.current?.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }, [route]);
  return <div className="app-shell">
    <a className="skip" href="#main-content" onClick={event => { event.preventDefault(); main.current?.focus(); }}>
      {t('Skip to content')}
    </a>
    <header className="mobile-header"><Brand /><span className="device-status"><ShieldCheck aria-hidden />{t('Fictional preview')}</span></header>
    <aside className="navigation">
      <div className="desktop-brand"><Brand /></div>
      <nav aria-label={t('Main navigation')}>{tabs.map(([id, label, Icon]) => <a
        key={id} href={path('/' + id)} aria-current={tab === id ? 'page' : undefined}>
        <Icon aria-hidden weight={tab === id ? 'fill' : 'regular'} /><span>{t(label)}</span>
      </a>)}</nav>
    </aside>
    <main id="main-content" ref={main} tabIndex={-1} className="main">
      <div className="content"><div key={route}>{children}</div></div>
    </main>
  </div>;
}
