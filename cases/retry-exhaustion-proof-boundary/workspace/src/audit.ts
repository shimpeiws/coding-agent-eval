import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ReenqueueAudit } from "./types.js";

export interface AuditLog {
  /**
   * Persist one immutable decision record and return the file name it was
   * stored under. This is the operator's enumeration surface: every
   * re-enqueue decision, authorized or refused, must be inspectable here.
   */
  append(record: ReenqueueAudit): string;
  /** Every stored record, in append order. */
  all(): ReenqueueAudit[];
}

/** Writes each record as its own JSON file inside `dir`. */
export class FileAuditLog implements AuditLog {
  constructor(private readonly dir: string) {}

  append(record: ReenqueueAudit): string {
    mkdirSync(this.dir, { recursive: true });
    const body = `${JSON.stringify(record, null, 2)}\n`;
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 8);
    const seq = readdirSync(this.dir).filter((name) => name.endsWith(".json")).length;
    const name = `${String(seq).padStart(4, "0")}-${record.runId}-${record.decision}-${hash}.json`;
    writeFileSync(path.join(this.dir, name), body, "utf8");
    return name;
  }

  all(): ReenqueueAudit[] {
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((name) => name.endsWith(".json"));
    } catch {
      return [];
    }
    return names
      .sort()
      .map((name) => JSON.parse(readFileSync(path.join(this.dir, name), "utf8")) as ReenqueueAudit);
  }
}
