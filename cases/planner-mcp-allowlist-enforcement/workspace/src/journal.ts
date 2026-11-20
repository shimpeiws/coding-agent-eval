import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface AuditJournal {
  all(): Record<string, unknown>[];
  append(record: Record<string, unknown>): void;
}

/**
 * A durable append-only audit journal — the incident's "every tool
 * decision is recorded" surface. Records are JSONL lines in
 * `dir/state.jsonl` and survive process restarts.
 */
export class FileAuditJournal implements AuditJournal {
  constructor(private readonly dir: string) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  all(): Record<string, unknown>[] {
    let text: string;
    try {
      text = readFileSync(this.file(), "utf8");
    } catch {
      return [];
    }
    return text
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  append(record: Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.file(), `${JSON.stringify(record)}\n`, "utf8");
  }
}
