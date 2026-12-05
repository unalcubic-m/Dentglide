import { readRecordsSnapshot } from '../../src/storage/repository';

export const bootSnapshotKey = 'dentglide-phantom-phone-snapshot-v1';

export function loadPreview() {
  const saved = sessionStorage.getItem(bootSnapshotKey);
  if (!saved) return;
  try {
    const { revision, records } = JSON.parse(saved);
    return { revision: typeof revision === 'number' ? revision : undefined, records: readRecordsSnapshot(records).records };
  } catch {
    return undefined;
  }
}
