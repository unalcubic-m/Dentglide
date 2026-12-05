import { CaretRight, Flask, NotePencil } from '@phosphor-icons/react';
import { Empty, path } from '../../src/components/ui';
import { labReturnsRoute, labReturnsView } from '../../src/domain/lab-returns';
import type { Records } from '../../src/domain/model';
import { t } from '../../src/i18n';
import { openRoute } from '../../src/navigation';
import { Planning } from '../../src/screens/Operations';
import { missingSessions } from './missing-sessions';
import './planning.css';

export const missingSessionView = 'missing-next-session';
const missingLabel = 'Sonraki seans bilgisi eksik hastalar';
export const missingRoute = '/planning?view=' + missingSessionView;

function MissingSessionList({ records, today, readyOnly }: { records: Records; today: string; readyOnly: boolean }) {
  const patients = missingSessions(records, today, readyOnly);
  const labLabel = t('Patients with work returned from lab');
  return <>
    <header className="page-header planning-header">
      <div>
        <h1>{t('Planning')}</h1>
        <p role="status">Sonraki seans bilgisi eksik · {patients.length} hasta</p>
      </div>
      <button className="icon-button planning-lab-filter" type="button" aria-label={labLabel} title={labLabel}
        aria-pressed={false} onClick={() => openRoute(labReturnsRoute)}>
        <Flask size={22} aria-hidden />
      </button>
    </header>
    {!patients.length ? <div className="panel"><Empty>Sonraki seans bilgisi eksik hasta yok.</Empty></div>
      : <ul className="panel compact-list" aria-label={missingLabel}>
        {patients.map(({ patient }) => <li key={patient.id} className="compact-list-row planning-patient-row missing-session-row">
          <a className="compact-row-link" href={path('/patients/' + patient.id + '/next-session?from=' + missingSessionView)}>
            <span className="compact-row-content"><strong>{patient.name}</strong></span>
            <CaretRight size={18} aria-hidden />
          </a>
        </li>)}
      </ul>}
  </>;
}

export default function PlanningPreview({ records, today, now, view, planningButton }: {
  records: Records; today: string; now: Date; view: string | null; planningButton: boolean;
}) {
  const selected = view === missingSessionView;
  return <div className="preview-session-planning">
    <button className="icon-button missing-session-filter" type="button" aria-label={missingLabel} title={missingLabel}
      aria-pressed={selected} onClick={() => openRoute(selected ? '/planning' : missingRoute)}>
      <NotePencil size={22} weight={selected ? 'fill' : 'regular'} aria-hidden />
    </button>
    {selected ? <MissingSessionList records={records} today={today} readyOnly={planningButton} />
      : <Planning records={records} today={today} now={now} labOnly={view === labReturnsView} />}
  </div>;
}
