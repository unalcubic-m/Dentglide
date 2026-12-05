import { useState } from 'react';
import { ButtonLink, Field, newId, RecordForm } from '../../src/components/ui';
import type { Records } from '../../src/domain/model';
import { planPatientImport, readPatientList } from '../../src/domain/patient-management';
import { getLocale, t } from '../../src/i18n';
import { importPatientList } from './records';

export default function PatientImportPreview({ records, today, refresh }: {
  records: Records; today: string; refresh: () => Promise<void>;
}) {
  const [entries, setEntries] = useState<ReturnType<typeof readPatientList>>();
  const [assignActive, setAssignActive] = useState(true);
  const [result, setResult] = useState<{ added: number; skipped: number }>();
  const planned = entries && planPatientImport(records, entries);
  return <div className="setup-panel">
    <h2>{t('Import patient list')}</h2>
    {planned && entries ? <RecordForm key="review" submit={t('Import patients')} disabled={!planned.additions.length}
      cancel={() => setEntries(undefined)} onSave={async () => {
        setResult(await importPatientList(entries, today, newId, assignActive));
        await refresh();
        setEntries(undefined);
      }}>
      <label className="check">
        <input type="checkbox" checked={assignActive} onChange={event => setAssignActive(event.target.checked)} />
        {getLocale() === 'tr' ? 'Dosyadaki Aktif hastaları Atanan olarak ekle' : 'Import Active entries as Assigned'}
      </label>
      <p role="status">
        {assignActive && <>{planned.active} {getLocale() === 'tr' ? 'Atanan' : 'Assigned'} · </>}
        {t(planned.skipped === 1 ? '{active} Active · {passive} Passive · {skipped} existing match'
          : '{active} Active · {passive} Passive · {skipped} existing matches',
        { active: assignActive ? 0 : planned.active, passive: planned.passive, skipped: planned.skipped })}
      </p>
    </RecordForm> : <RecordForm key="select" submit={t('Review')} onSave={async data => {
      const file = data.get('patientList');
      if (!(file instanceof File) || !file.size) throw new Error('Choose a valid Dentglide patient list in JSON format.');
      if (file.size > 2 * 1024 * 1024) throw new Error('The selected file is too large.');
      setEntries(readPatientList(await file.text()));
      setAssignActive(true);
      setResult(undefined);
    }}>
      <Field label={t('Choose patient list')}><input type="file" name="patientList" accept=".json,application/json" required /></Field>
      <p className="form-intro">{t('Choose a Dentglide JSON patient list. Matching names keep their existing records.')}</p>
    </RecordForm>}
    {result && <>
      <p className="save-status" role="status">{t(result.added === 1 ? 'Imported {count} patient.' : 'Imported {count} patients.', { count: result.added })}{' '}
        {t(result.skipped === 1 ? '{count} existing match skipped.' : '{count} existing matches skipped.', { count: result.skipped })}</p>
      <ButtonLink secondary to="/patients">{t('View patients')}</ButtonLink>
    </>}
  </div>;
}
