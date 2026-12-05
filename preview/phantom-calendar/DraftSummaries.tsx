import { CalendarBlank } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import type { PlanVersion } from './PlanComparison';
import { maximumActiveDelayDays, trialDelayLimitDays } from './optimize-plan';
import type { CalendarPlan } from './plan';
import { activeWaits } from './search-orders';
import './DraftSummaries.css';

const average = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const draftVersions = [
  { key: 'current', label: 'İlk taslak' },
  { key: 'threeDays', label: `${maximumActiveDelayDays} gün sınırı` },
  { key: 'sevenDays', label: `${trialDelayLimitDays} gün sınırı` },
] as const;

export const meanVersions = [
  draftVersions[0],
  { key: 'mean', label: 'Dengeli taslak' },
] as const;

type Props = {
  mode?: 'limits' | 'mean';
  baseline: CalendarPlan;
  threeDays?: CalendarPlan;
  sevenDays?: CalendarPlan;
  meanPlan?: CalendarPlan;
  onOpen: (version: PlanVersion) => void;
};

export function DraftSummaries({ mode = 'limits', baseline, threeDays, sevenDays, meanPlan, onOpen }: Props) {
  const plans = { current: baseline, threeDays, sevenDays, mean: meanPlan };
  const versions = mode === 'mean' ? meanVersions : draftVersions;
  const columns = versions.map(version => {
    const plan = plans[version.key];
    return { ...version, stats: plan && activeWaits(plan) };
  });
  function metric(key: string, label: string, render: (stats: ReturnType<typeof activeWaits>) => ReactNode) {
    const id = `draft-metric-${key}`;
    return <tbody>
      <tr><th id={id} colSpan={columns.length} scope="rowgroup">{label}</th></tr>
      <tr>{columns.map(({ key: version, stats }) =>
        <td key={version} headers={`draft-heading-${version} ${id}`}>{stats ? render(stats) : '—'}</td>
      )}</tr>
    </tbody>;
  }
  const meanRow = metric('average', 'Ortalama Aktif seans aralığı', ({ waits, total }) => {
    if (!waits.length) return '—';
    const value = `${average.format(total / waits.length)} gün`;
    return mode === 'mean' ? <strong>{value}</strong> : value;
  });
  return <table className="phantom-draft-summaries" aria-label="Taslaklarda Aktif seans aralıkları">
    <thead><tr>{columns.map(({ key, label }) =>
      <th id={`draft-heading-${key}`} key={key} scope="col">{label}</th>
    )}</tr></thead>
    {metric('longest', 'En uzun Aktif seans aralığı', ({ waits }) => {
      if (!waits.length) return '—';
      const longest = waits[0].gap;
      return <>
        <strong>{longest} gün</strong>
        {waits.filter(({ gap }) => gap === longest).map(({ entry }) =>
          <small key={entry.patient.id}>{entry.patient.name}</small>)}
      </>;
    })}
    {meanRow}
    {columns.some(({ stats }) => stats && stats.waits.length > 1) && metric('next', 'Sonraki en uzun iki aralık', ({ waits }) =>
      waits.slice(1, 3).map(({ gap }) => `${gap} gün`).join(' · ') || '—')}
    {columns.some(({ stats }) => stats && stats.unplaced > 0) && metric('unplaced', 'Boşluk bulunamayan', ({ unplaced }) => `${unplaced} hasta`)}
    <tfoot><tr>{columns.map(({ key, label, stats }) => <td key={key}>
      <button className="button secondary" type="button" aria-label={`${label} takvimini aç`} disabled={!stats} onClick={() => onOpen(key)}>
        <CalendarBlank size={16} aria-hidden />Takvim
      </button>
    </td>)}</tr></tfoot>
  </table>;
}
