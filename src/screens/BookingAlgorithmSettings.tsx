import { useState } from 'react';
import { bookingAlgorithms, type BookingAlgorithm } from '../domain/model';
import { PageHeader } from '../components/ui';
import { errorMessage, getLocale } from '../i18n';
import './booking-algorithm.css';

const options = {
  balanced: {
    tr: ['Dengeli taslak', 'Aktif hastaların seans aralıklarını birlikte değerlendirir ve uzun beklemeleri kısaltmaya çalışır.'],
    en: ['Balanced draft', 'Considers Active patients together and aims to shorten the longest waits between appointments.'],
  },
  first: {
    tr: ['Her zaman ilk', 'Randevu süresine uyan en erken boş saati önerir.'],
    en: ['Always first', 'Suggests the earliest opening that fits the appointment.'],
  },
  optimum: {
    tr: ['Boşluk bırakan optimum', 'Kısa randevular için mümkün olduğunda üç saatlik bir boşluğu korur.'],
    en: ['Gap-preserving optimum', 'For shorter appointments, keeps a three-hour opening available when possible.'],
  },
} as const;

export function bookingAlgorithmSettingsTitle() {
  return getLocale() === 'tr' ? 'Randevu algoritması' : 'Appointment algorithm';
}

export function bookingAlgorithmLabel(algorithm: BookingAlgorithm) {
  return options[algorithm][getLocale()][0];
}

export default function BookingAlgorithmSettings({ algorithm, onChange }: {
  algorithm: BookingAlgorithm; onChange: (choice: BookingAlgorithm) => Promise<void>;
}) {
  const title = bookingAlgorithmSettingsTitle();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function choose(option: BookingAlgorithm) {
    setSaving(true);
    setError('');
    try { await onChange(option); }
    catch (failure) { setError(errorMessage(failure, 'Could not save. Try again.')); }
    finally { setSaving(false); }
  }
  return <>
    <PageHeader title={title} back="/data" />
    <fieldset disabled={saving} className="panel booking-algorithm-options">
      <legend className="visually-hidden">{title}</legend>
      {bookingAlgorithms.map(option => {
        const [label, description] = options[option][getLocale()];
        return <label key={option} className="booking-algorithm-option">
          <input type="radio" name="booking-algorithm" value={option} checked={algorithm === option}
            aria-labelledby={'algorithm-label-' + option} aria-describedby={'algorithm-description-' + option}
            onChange={() => void choose(option)} />
          <span><strong id={'algorithm-label-' + option}>{label}</strong>
            <small id={'algorithm-description-' + option}>{description}</small></span>
        </label>;
      })}
    </fieldset>
    {error && <p role="alert" className="form-error">{error}</p>}
  </>;
}
