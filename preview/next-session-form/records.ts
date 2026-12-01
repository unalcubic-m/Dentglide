import { z } from 'zod';
import { decodeRecords, nextSessionSchema, type NextSession, type RecordChange, type Records } from '../../src/domain/model';
import { fictionalRecords } from '../../src/storage/fixtures';
import { readRecordsSnapshot, type Repository } from '../../src/storage/repository';

type InitialNextSession = NextSession & { patientId: string };
export type PreviewRecords = Records & { initialNextSessions?: InitialNextSession[] };

const initialSessions = z.array(nextSessionSchema.extend({ patientId: z.string().min(1) }))
  .refine(rows => new Set(rows.map(row => row.patientId)).size === rows.length);

function withInitialSessions(records: Records, value: unknown): PreviewRecords {
  if (value === undefined) return records;
  const patientIds = new Set(records.patients.map(patient => patient.id));
  const plans = initialSessions.parse(value).filter(row => patientIds.has(row.patientId));
  return plans.length ? { ...records, initialNextSessions: plans } : records;
}

export class NextSessionPreviewRepository implements Repository {
  constructor(private readonly storage: Storage, private readonly key: string) {}

  private read(): PreviewRecords {
    const stored = this.storage.getItem(this.key);
    if (!stored) return fictionalRecords();
    const { records, repaired } = readRecordsSnapshot(stored);
    const snapshot = withInitialSessions(records, JSON.parse(stored).initialNextSessions);
    if (repaired) this.storage.setItem(this.key, repaired);
    return snapshot;
  }

  async load() { return this.read(); }

  async update(change: RecordChange): Promise<PreviewRecords> {
    // Keep each fictional record change and its preview-only estimates in a single storage write.
    const current = this.read();
    const changed: PreviewRecords = change(current);
    const next = withInitialSessions(decodeRecords(changed), changed.initialNextSessions ?? current.initialNextSessions);
    this.storage.setItem(this.key, JSON.stringify(next));
    return next;
  }
}
