import type { CapturedWrite } from "./model.js";

/**
 * The durable sink the capture path writes to. `put` is called once per file
 * section of an accepted patch, in patch order. It may fail; failures
 * propagate to the caller.
 */
export interface CaptureStore {
  put(record: CapturedWrite): void;
}

/**
 * An in-memory capture store. Durability is modeled by the store outliving
 * the ingest calls that write to it — the same instance serves later
 * captures.
 */
export class InMemoryCaptureStore implements CaptureStore {
  private readonly records: CapturedWrite[] = [];

  put(record: CapturedWrite): void {
    this.records.push({ ...record, added: [...record.added] });
  }

  /** Every record written so far, in write order. */
  read(): CapturedWrite[] {
    return this.records.map((record) => ({ ...record, added: [...record.added] }));
  }
}
