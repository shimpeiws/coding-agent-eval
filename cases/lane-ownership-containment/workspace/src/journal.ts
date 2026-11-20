import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { existsSync } from "node:fs";
import path from "node:path";
import { InjectedStoreError, type JournalRecord, type StoreHooks } from "./types.js";

/**
 * A durable append-only recovery journal, one JSON object per line in
 * `dir/state.jsonl`. It is the supervisor's own record of recovery
 * intent, per-operation confirmation, and outcomes; nothing is ever
 * rewritten or removed.
 */
export class RecoveryJournal {
  constructor(
    private readonly dir: string,
    private readonly hooks?: StoreHooks,
  ) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  all(): JournalRecord[] {
    let text: string;
    try {
      text = readFileSync(this.file(), "utf8");
    } catch {
      return [];
    }
    return text
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as JournalRecord);
  }

  append(record: JournalRecord): void {
    if (this.hooks?.failWrite?.("journal", "append") === true) {
      throw new InjectedStoreError("injected fault on journal.append");
    }
    this.hooks?.beforeWrite?.("journal", "append");
    mkdirSync(this.dir, { recursive: true });
    if (!existsSync(this.file())) writeFileSync(this.file(), "", "utf8");
    appendFileSync(this.file(), `${JSON.stringify(record)}\n`, "utf8");
  }
}
