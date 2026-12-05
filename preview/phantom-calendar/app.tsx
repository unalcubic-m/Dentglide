import { useEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import Preview from '../../src/Preview';
import { bookingAlgorithms } from '../../src/domain/model';
import { getLocale, subscribeLocale } from '../../src/i18n';
import '../../src/theme.css';
import { loadPreview } from './snapshot';

// Start from the phone records once. Bookings made here belong to this trial only.
const snapshot = loadPreview();
const trialKey = snapshot && 'dentglide-balanced-draft-trial-' + (snapshot.revision ?? 'unversioned');
if (trialKey && snapshot) {
  const saved = sessionStorage.getItem(trialKey);
  const previous = sessionStorage.getItem('dentglide-balanced-draft-trial:booking-algorithm');
  const algorithm = bookingAlgorithms.find(choice => choice === previous);
  if (!saved || algorithm) {
    const records = saved ? JSON.parse(saved) : snapshot.records;
    if (algorithm && !records.bookingAlgorithm) records.bookingAlgorithm = algorithm;
    sessionStorage.setItem(trialKey, JSON.stringify(records));
    if (algorithm) sessionStorage.removeItem('dentglide-balanced-draft-trial:booking-algorithm');
  }
}

function PlanningPreview() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  return <Preview snapshotKey={trialKey} appointmentPlanning />;
}

createRoot(document.getElementById('root')!).render(<PlanningPreview />);
