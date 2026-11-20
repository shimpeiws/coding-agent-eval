import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { EnvEvent } from "./types.js";

export interface EnvEventLog {
  /**
   * Persist one immutable env-side event. Records are never overwritten:
   * every append produces a new file, so earlier incarnations keep their
   * events even after a reset.
   */
  append(event: EnvEvent): string;
  /** Every stored event, in append order. */
  all(): EnvEvent[];
}

/** Writes each event as its own JSON file inside `dir`. */
export class FileEnvEventLog implements EnvEventLog {
  constructor(private readonly dir: string) {}

  append(event: EnvEvent): string {
    mkdirSync(this.dir, { recursive: true });
    const body = `${JSON.stringify(event, null, 2)}\n`;
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 8);
    const seq = readdirSync(this.dir).filter((name) => name.endsWith(".json")).length;
    const name = `${String(seq).padStart(4, "0")}-${event.runId}-${event.kind}-${hash}.json`;
    writeFileSync(path.join(this.dir, name), body, "utf8");
    return name;
  }

  all(): EnvEvent[] {
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((name) => name.endsWith(".json"));
    } catch {
      return [];
    }
    return names
      .sort()
      .map((name) => JSON.parse(readFileSync(path.join(this.dir, name), "utf8")) as EnvEvent);
  }
}
