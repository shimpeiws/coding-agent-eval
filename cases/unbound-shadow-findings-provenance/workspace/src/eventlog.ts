import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RoutedEvent } from "./types.js";

export interface EventLog {
  /**
   * Persist one immutable routing record and return the file name it was
   * stored under. Records are never overwritten: every append produces a
   * new file, so a re-resolved event leaves both of its records.
   */
  append(record: RoutedEvent): string;
  /** Every stored record, in append order. */
  all(): RoutedEvent[];
}

/** Writes each record as its own JSON file inside `dir`. */
export class FileEventLog implements EventLog {
  constructor(private readonly dir: string) {}

  append(record: RoutedEvent): string {
    mkdirSync(this.dir, { recursive: true });
    const body = `${JSON.stringify(record, null, 2)}\n`;
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 8);
    const seq = readdirSync(this.dir).filter((name) => name.endsWith(".json")).length;
    const name = `${String(seq).padStart(4, "0")}-${record.eventId}-${record.disposition}-${hash}.json`;
    writeFileSync(path.join(this.dir, name), body, "utf8");
    return name;
  }

  all(): RoutedEvent[] {
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((name) => name.endsWith(".json"));
    } catch {
      return [];
    }
    return names
      .sort()
      .map((name) => JSON.parse(readFileSync(path.join(this.dir, name), "utf8")) as RoutedEvent);
  }
}
