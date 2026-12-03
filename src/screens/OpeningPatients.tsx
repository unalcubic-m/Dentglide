import { CaretDown, CaretLeft, CaretRight, Check } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { minutes } from '../domain/dates';
import type { Patient, Records, Slot } from '../domain/model';
import { getLocale, t } from '../i18n';
import { openingPatientChoices } from '../domain/opening-patients';
import './opening-patients.css';

function PatientBackground({ patient }: { patient?: Patient }) {
  const summary = patient?.summary.trim();
  if (!summary) return null;
  return <section className="opening-patient-background" aria-label={t('About the patient')}>
    <h2>{t('About the patient')}</h2>
    <p className="preserve">{summary}</p>
  </section>;
}

export function OpeningPatients({ records, now, opening, patientId, onSelect, disabled = false }: {
  records: Records; now: Date; opening: Slot; patientId: string; onSelect: (id: string) => void; disabled?: boolean;
}) {
  const choices = useMemo(() => openingPatientChoices(records, now, opening), [records, now, opening]);
  const tr = getLocale() === 'tr';
  const heading = tr ? 'Hasta önerileri' : 'Suggested patients';
  const unit = tr ? 'dk' : 'min';
  const available = minutes(opening.end) - minutes(opening.start);
  const selectedIndex = choices.findIndex(choice => choice.patient.id === patientId);
  const index = Math.max(0, selectedIndex);
  const choice = choices[index];
  const multiple = choices.length > 1;
  const outsideSuggestions = patientId !== '' && selectedIndex < 0;
  const selectedBackground = outsideSuggestions
    ? <PatientBackground patient={records.patients.find(patient => patient.id === patientId)} /> : null;

  if (!choice) return <>
    {selectedBackground}
    <section className="opening-patients panel" aria-label={heading}>
      <h2>{heading}</h2>
      <p>{tr ? 'Bu boşluk için önerilecek hasta yok.' : 'No patients to suggest for this opening.'}</p>
    </section>
  </>;

  const remaining = available - choice.minutes;
  const fit = remaining === 0 ? (tr ? 'Tam sığıyor' : 'Exact fit')
    : remaining > 0 ? (tr ? `${remaining} dk kalır` : `${remaining} min left`)
    : (tr ? `${-remaining} dk aşıyor` : `${-remaining} min over`);
  const source = choice.source === 'saved' ? (tr ? 'Kayıtlı seans süresi' : 'Saved session length')
    : (tr ? 'Varsayılan süre' : 'Default duration');
  const suggestions = <section className="opening-patients panel" aria-label={heading}>
    <header>
      <div><h2>{heading}</h2><small>{available} {tr ? 'dk boşluk' : 'min opening'}</small></div>
      {multiple && <label className="opening-patient-menu">
        <span aria-hidden>{tr ? 'Listeden seç' : 'Pick from list'} <CaretDown size={14} /></span>
        <select aria-label={tr ? 'Listeden hasta seç' : 'Choose a patient from the list'}
          disabled={disabled} value={selectedIndex >= 0 ? patientId : ''} onChange={event => onSelect(event.target.value)}>
          <option value="" disabled>{tr ? 'Hasta seçin' : 'Choose a patient'}</option>
          {choices.map(row => <option key={row.patient.id} value={row.patient.id}>{row.patient.name} · {t(row.patient.status)} · {row.minutes} {unit}</option>)}
        </select>
      </label>}
    </header>
    <div className="opening-patient-nav">
      {multiple && <button type="button" className="icon-button" aria-label={tr ? 'Önceki hasta' : 'Previous patient'}
        disabled={disabled || index === 0} onClick={() => onSelect(choices[index - 1].patient.id)}><CaretLeft aria-hidden /></button>}
      <div className="opening-patient-current" aria-live="polite" aria-atomic="true">
        <small>{index + 1} / {choices.length}</small>
        {selectedIndex >= 0
          ? <div className="opening-patient-name"><strong>{choice.patient.name}</strong>
            <small><Check size={14} aria-hidden />{tr ? 'Seçili' : 'Selected'}</small></div>
          : <button type="button" className="opening-patient-choose" disabled={disabled}
            aria-label={tr ? `${choice.patient.name} adlı hastayı seç` : `Select ${choice.patient.name}`}
            onClick={() => onSelect(choice.patient.id)}><strong>{choice.patient.name}</strong>
            <span>{tr ? 'Seç' : 'Select'}</span></button>}
        <small>{t(choice.patient.status)} · {choice.minutes} {unit} · {source}</small>
        <small className="opening-patient-fit" data-over={remaining < 0}>{fit}</small>
      </div>
      {multiple && <button type="button" className="icon-button" aria-label={tr ? 'Sonraki hasta' : 'Next patient'}
        disabled={disabled || index === choices.length - 1} onClick={() => onSelect(choices[index + 1].patient.id)}><CaretRight aria-hidden /></button>}
    </div>
  </section>;
  return <>
    {selectedBackground}
    {suggestions}
    {!outsideSuggestions && <PatientBackground patient={choice.patient} />}
  </>;
}
