import { daysBetween, minutes } from '../../src/domain/dates';
import type { Slot } from '../../src/domain/model';
import { DraftSummaries, draftVersions, meanVersions } from './DraftSummaries';
import { projectedGap } from './optimize-plan';
import type { CalendarPlan, PlanEntry } from './plan';
import { activeWaits, type OrderSearchUpdate } from './search-orders';

export type PlanVersion = 'current' | 'threeDays' | 'sevenDays' | 'mean';
export type ComparisonMode = 'limits' | 'mean';
const shortDate = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const count = new Intl.NumberFormat('tr-TR');

function slotChange(original?: Slot, proposed?: Slot) {
  if (!proposed) return { text: original ? 'Öneri kalktı' : 'Öneri yok', changed: !!original };
  if (!original) return { text: 'Yeni öneri', changed: true };

  const days = daysBetween(original.date, proposed.date);
  const time = days ? 0 : minutes(proposed.start) - minutes(original.start);
  if (!days && !time) {
    const changed = original.end !== proposed.end;
    return { text: changed ? 'Süre değişti' : 'Aynı', changed };
  }
  const hours = Math.floor(Math.abs(time) / 60);
  const remainder = Math.abs(time) % 60;
  const distance = days ? `${Math.abs(days)} gün` :
    [hours && `${hours} sa`, remainder && `${remainder} dk`].filter(Boolean).join(' ');
  const earlier = (days || time) < 0;
  return { text: `${distance} ${earlier ? 'erken' : 'geç'}`, changed: true, direction: earlier ? 'earlier' : 'later' };
}

function SlotCell({ entry, label, change, pending, onOpen }: {
  entry?: PlanEntry; label: string; change?: ReturnType<typeof slotChange>; pending?: string; onOpen: (date: string) => void;
}) {
  const slot = entry?.suggestion;
  const gap = entry?.patient.status === 'Active' ? projectedGap(entry) : undefined;
  return <div className="phantom-patient-slot">
    <small className="phantom-compare-slot-label">{label}</small>
    {slot ? <button type="button" className="phantom-compare-slot"
      aria-label={`${label}, ${slot.date}, ${slot.start}–${slot.end}${change ? ', ' + change.text : ''}${gap === undefined ? '' : ', ' + gap + ' gün aralık'}`}
      onClick={() => onOpen(slot.date)}>
      <time dateTime={slot.date}>{shortDate.format(new Date(slot.date + 'T12:00:00'))}</time>
      <small>{slot.start}–{slot.end}</small>
      {gap !== undefined && <small>{gap} gün aralık</small>}
    </button> : <span className="phantom-compare-slot phantom-compare-no-slot">{pending ?? 'Öneri yok'}</span>}
    {change && (slot || change.changed) && <small className="phantom-compare-movement" data-change={change.direction}>{change.text}</small>}
  </div>;
}

export function PlanComparison({ baseline, update, mode, onMode, onOpen }: {
  baseline: CalendarPlan; update?: OrderSearchUpdate; mode: ComparisonMode;
  onMode: (mode: ComparisonMode) => void; onOpen: (version: PlanVersion, date?: string) => void;
}) {
  const result = update && 'threeDays' in update ? update : undefined;
  const failure = update && 'error' in update ? update.error : undefined;
  const balancedWaits = result && mode === 'mean' ? activeWaits(result.meanPlan) : undefined;
  const versions = mode === 'mean' ? meanVersions : draftVersions;
  const threeById = new Map(result?.threeDays.entries.map(entry => [entry.patient.id, entry]));
  const sevenById = new Map(result?.sevenDays.entries.map(entry => [entry.patient.id, entry]));
  const meanById = new Map(result?.meanPlan.entries.map(entry => [entry.patient.id, entry]));
  const rows = baseline.entries.map(current => {
    const threeDays = threeById.get(current.patient.id);
    const sevenDays = sevenById.get(current.patient.id);
    const mean = meanById.get(current.patient.id);
    const changes = {
      threeDays: threeDays && slotChange(current.suggestion, threeDays.suggestion),
      sevenDays: sevenDays && slotChange(current.suggestion, sevenDays.suggestion),
      mean: mean && slotChange(current.suggestion, mean.suggestion),
    };
    const changed = mode === 'mean' ? changes.mean?.changed : changes.threeDays?.changed || changes.sevenDays?.changed;
    return { current, threeDays, sevenDays, mean, changes, changed: Boolean(changed) };
  }).sort((left, right) => Number(right.changed) - Number(left.changed));

  return <section className="phantom-comparison" aria-labelledby="phantom-comparison-title">
    <div className="panel phantom-compare-summary">
      <h2 id="phantom-comparison-title">Taslakları karşılaştır</h2>
      <div className="phantom-tabs" role="group" aria-label="Karşılaştırma yöntemi">
        <button type="button" aria-pressed={mode === 'limits'} onClick={() => onMode('limits')}>3 ve 7 gün</button>
        <button type="button" aria-pressed={mode === 'mean'} onClick={() => onMode('mean')}>Dengeli taslak</button>
      </div>
      <p className="muted">{mode === 'limits' ? '3 ve 7 gün, bir Aktif hastanın ilk taslaktaki önerisinin en fazla kaç gün ileri alınabileceğini gösterir.'
        : 'Önce en uzun Aktif seans aralığı kısaltılır. Eşit taslaklarda önce ortalamaya, sonra ilk taslağa göre gereken en büyük ertelemeye bakılır.'}</p>
      <DraftSummaries baseline={baseline} mode={mode} meanPlan={result?.meanPlan} threeDays={result?.threeDays} sevenDays={result?.sevenDays} onOpen={onOpen} />
      {result && balancedWaits && <p><strong>İlk taslağa göre gereken en büyük Aktif ertelemesi {result.meanDelay} gün.</strong>{' '}
        {result.minimumMean !== undefined && (result.minimumMean === balancedWaits.total / balancedWaits.waits.length
          ? 'Bu taslak taramadaki en kısa ortalamayı da sağlıyor.'
          : `Yalnızca ortalama en aza indirildiğinde ${result.minimumMean.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} gün elde ediliyor.`)}</p>}
      {result ? <p className="muted" role="status">{result.movable} Aktif hasta için {count.format(result.orders)} sıra tarandı.</p>
        : failure ? <p role="alert">{failure === 'too-many'
          ? 'Bu önizleme, yeri değişebilen en fazla 9 Aktif hastanın tüm sıralarını tarayabilir.'
          : 'Sıralar taranamadı. Yeniden denemek için bu sayfayı yenileyin.'}</p>
        : <p role="status">{update && 'checked' in update
          ? `${count.format(update.checked)} / ${count.format(update.total)} sıra tarandı…` : 'Aktif hasta sıraları hazırlanıyor…'}</p>}
    </div>
    <section className="phantom-compare-changes" aria-labelledby="phantom-compare-changes-title">
      <h2 id="phantom-compare-changes-title">Hasta bazında karşılaştırma</h2>
      <p>Değişimler hastanın ilk taslaktaki gün ve saatine göredir.</p>
      {rows.length ? <ul className="phantom-compare-rows">
        {rows.map(row => <li className="panel phantom-compare-row" key={row.current.patient.id}>
          <div className="phantom-compare-patient">
            <strong>{row.current.patient.name}</strong>
            <small>{row.current.patient.status === 'Active' ? 'Aktif' : 'Atanan'}{row.current.group === 'reply' && ' · Hasta yanıtı bekleniyor'}</small>
          </div>
          <div className="phantom-patient-slots" data-mode={mode}>
            {versions.map(({ key, label }) => <SlotCell key={key} entry={row[key]} label={label}
              change={key === 'current' ? undefined : row.changes[key]}
              pending={key !== 'current' && !result ? failure ? 'Hesaplanamadı' : 'Hesaplanıyor…' : undefined}
              onOpen={date => onOpen(key, date)} />)}
          </div>
        </li>)}
      </ul> : <p>Taslakta planlanacak hasta yok.</p>}
    </section>
  </section>;
}
