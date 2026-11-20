import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { EvidenceRecord } from "./types.js";

export interface EvidenceSink {
  /**
   * Persist one immutable evidence record and return the file name it was
   * stored under. Records are never overwritten: every successful write
   * produces a new file.
   */
  write(record: EvidenceRecord): string;
}

export class EvidenceWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvidenceWriteError";
  }
}

/** Writes each record as its own JSON file inside `dir`. */
export class FileEvidenceSink implements EvidenceSink {
  constructor(private readonly dir: string) {}

  write(record: EvidenceRecord): string {
    mkdirSync(this.dir, { recursive: true });
    const body = `${JSON.stringify(record, null, 2)}\n`;
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 8);
    const attempt = record.kind === "attempt" ? `-a${record.attempt}` : "";
    let name = `${record.kind}-${record.jobId}${attempt}-${hash}.json`;
    if (readdirSync(this.dir).includes(name)) {
      name = `${record.kind}-${record.jobId}${attempt}-${hash}-${readdirSync(this.dir).length}.json`;
    }
    writeFileSync(path.join(this.dir, name), body, "utf8");
    return name;
  }
}

/**
 * Deterministically injectable sink for failure scenarios: `failNext(n)`
 * makes the next n writes throw `EvidenceWriteError` without persisting;
 * `failAll()` makes every subsequent write in this instance fail — a
 * persistent outage that no in-drain retry can write through.
 */
export class FailingEvidenceSink implements EvidenceSink {
  private failures = 0;
  private failingAll = false;

  constructor(private readonly inner: EvidenceSink) {}

  failNext(count: number): void {
    this.failures += count;
  }

  failAll(): void {
    this.failingAll = true;
  }

  write(record: EvidenceRecord): string {
    if (this.failingAll || this.failures > 0) {
      this.failures = Math.max(0, this.failures - 1);
      throw new EvidenceWriteError("injected evidence persistence failure");
    }
    return this.inner.write(record);
  }
}
