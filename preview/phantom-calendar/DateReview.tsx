import { ArrowLeft, CalendarCheck, CaretRight } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { Field, Pill, RecordForm, value } from '../../src/components/ui';
import type { Patient, Records } from '../../src/domain/model';
import { assignmentDate, isReviewDate, type DateReviewKind, type ReviewedDates } from './review-dates';

const dateLabels = { treatment: 'Tedavi başlangıç tarihi', assignment: 'Atanma tarihi' };

type DateRow = { patient: Patient; confirmed?: string; suggested?: string };

export function RankingStatus({ pending, hasPatients, usesTreatmentDates, onReview }: {
  pending: number; hasPatients: boolean; usesTreatmentDates: boolean; onReview: () => void;
}) {
  const activeFactors = usesTreatmentDates ? '3 etken kullanılıyor' : '2 etken kullanılıyor';
  return <section className="panel phantom-ranking" aria-label="Sıralama durumu">
    <div className="phantom-ranking-heading">
      <CalendarCheck size={21} aria-hidden />
      <div role="status" aria-atomic="true">
        <strong>{hasPatients ? activeFactors : 'Sıralanacak Aktif hasta yok'}</strong>
        {hasPatients && <p>Son tamamlanan randevu ve hasta önceliği{usesTreatmentDates && ', doğrulanan tedavi başlangıcı'}.</p>}
        {pending > 0 && <p>{pending} hastanın tedavi başlangıç tarihi doğrulanmayı bekliyor.</p>}
      </div>
    </div>
    <button type="button" className="button secondary" onClick={onReview}>
      {pending ? 'Eksik tarihleri tamamla' : 'Tarihleri gözden geçir'}<CaretRight size={17} aria-hidden />
    </button>
  </section>;
}

function DateReviewRow({ row, kind, today, onSave, onRevoke }: {
  row: DateRow; kind: DateReviewKind; today: string;
  onSave: (date: string) => void; onRevoke: () => void;
}) {
  const label = dateLabels[kind];
  return <li className="panel phantom-review-row" aria-label={row.patient.name}>
    <strong>{row.patient.name}</strong>
    {!row.confirmed && row.suggested && <small>Telefon kaydındaki tarih · Onay bekliyor</small>}
    <RecordForm submit={kind === 'treatment' ? 'Doğrula ve kaydet' : 'Tarihi kaydet'}
      beforeSubmit={kind === 'treatment' && row.confirmed && <button type="button" className="text-button" onClick={onRevoke}>Onayı kaldır</button>}
      onSave={async data => {
        const date = value(data, 'reviewDate');
        if (!isReviewDate(date, today)) throw new Error('Bugün veya daha önceki geçerli bir tarih girin.');
        onSave(date);
      }}>
      <Field label={label}><input name="reviewDate" type="date" min="0001-01-01" max={today}
        required defaultValue={row.confirmed ?? row.suggested} /></Field>
    </RecordForm>
  </li>;
}

export function DateReview({ kind, patients, treatments, dates, today, onNavigate, onBack, onSave }: {
  kind: DateReviewKind; patients: Patient[]; treatments: Records['treatments']; dates: ReviewedDates; today: string;
  onNavigate: (kind: DateReviewKind) => void; onBack: () => void; onSave: (patientId: string, date?: string) => void;
}) {
  const pendingSection = useRef<HTMLElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef(false);
  const [feedback, setFeedback] = useState('');
  const recordedStarts = new Map<string, Set<string>>();
  for (const treatment of treatments) {
    if (treatment.status !== 'Active' || !isReviewDate(treatment.startedOn, today)) continue;
    const options = recordedStarts.get(treatment.patientId) ?? new Set<string>();
    options.add(treatment.startedOn);
    recordedStarts.set(treatment.patientId, options);
  }
  const rows = patients.map((patient): DateRow => {
    if (kind === 'assignment') return { patient, confirmed: assignmentDate(patient, dates, today) };
    const reviewed = dates.treatment[patient.id];
    const candidates = recordedStarts.get(patient.id);
    return { patient, confirmed: isReviewDate(reviewed, today) ? reviewed : undefined,
      suggested: candidates?.size === 1 ? [...candidates][0] : undefined };
  });
  const pending = rows.filter(row => !row.confirmed);
  const confirmed = rows.filter(row => row.confirmed);
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    (pendingSection.current?.querySelector('input') ?? backButton.current)?.focus();
  }, [pending.length]);

  function renderRow(row: DateRow) {
    return <DateReviewRow key={row.patient.id} row={row} kind={kind} today={today} onSave={date => {
      focusNext.current = !row.confirmed;
      onSave(row.patient.id, date);
      setFeedback(kind === 'treatment' ? 'Tarih taslakta doğrulandı.' : 'Atanma tarihi taslağa kaydedildi.');
    }} onRevoke={() => {
      focusNext.current = true;
      onSave(row.patient.id);
      setFeedback('Onay kaldırıldı.');
    }} />;
  }

  return <>
    <button type="button" className="text-button phantom-review-back" onClick={onBack} ref={backButton}>
      <ArrowLeft size={18} aria-hidden /> Taslak takvime dön
    </button>
    <header className="phantom-title phantom-review-title">
      <span className="phantom-title-icon"><CalendarCheck size={23} aria-hidden /></span>
      <div><h1>Tarihleri tamamla</h1><p>Girilen tarihler bu taslakta kullanılır.</p></div>
    </header>
    <nav className="phantom-tabs" aria-label="Tarih türü">
      <button type="button" aria-current={kind === 'treatment' ? 'page' : undefined} onClick={() => onNavigate('treatment')}>Tedavi başlangıcı</button>
      <button type="button" aria-current={kind === 'assignment' ? 'page' : undefined} onClick={() => onNavigate('assignment')}>Atanma tarihi</button>
    </nav>
    <p className="phantom-review-note">
      {kind === 'treatment' ? 'Mevcut tedavinin başlangıç tarihini hastane kaydından doğrulayın.' : 'Atanan hastalar hastanedeki atanma tarihine göre sıralanır.'}
    </p>
    <span className="visually-hidden" role="status">{feedback}</span>
    <section className="phantom-review-section" ref={pendingSection} aria-labelledby="phantom-review-pending-title">
      <div className="phantom-section-heading">
        <h2 id="phantom-review-pending-title">{kind === 'treatment' ? 'Onay bekleyen hastalar' : 'Atanma tarihi eksik olanlar'}</h2>
        <Pill>{pending.length}</Pill>
      </div>
      {pending.length ? <ul className="phantom-review-list">{pending.map(renderRow)}</ul>
        : <p className="panel padded">{rows.length
          ? kind === 'treatment' ? 'Tüm tarihler doğrulandı. Taslak artık 3 etkeni kullanıyor.' : 'Tüm Atanan hastaların tarihi kayıtlı.'
          : kind === 'treatment' ? 'Bu taslakta sıralanacak Aktif hasta yok.' : 'Atanan hasta yok.'}</p>}
    </section>
    {confirmed.length > 0 && <details className="phantom-review-confirmed">
      <summary>{kind === 'treatment' ? 'Doğrulanan tarihler' : 'Kayıtlı tarihler'} ({confirmed.length})</summary>
      <ul className="phantom-review-list">{confirmed.map(renderRow)}</ul>
    </details>}
  </>;
}
