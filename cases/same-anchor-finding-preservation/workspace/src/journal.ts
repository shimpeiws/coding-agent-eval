import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PostDecisionAudit } from "./types.js";

export interface PostJournal {
  all(): PostDecisionAudit[];
  /** Append one post-decision audit record — the contract write. */
  append(record: PostDecisionAudit): void;
}

/**
 * A durable append-only journal of publish decisions — the operator-
 * enumerable audit trail. Records are JSONL lines in `dir/state.jsonl`.
 * `append` is the contract write; `entries` is a fixture affordance.
 */
export class FilePostJournal implements PostJournal {
  constructor(private readonly dir: string) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  all(): PostDecisionAudit[] {
    try {
      return readFileSync(this.file(), "utf8")
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as PostDecisionAudit);
    } catch {
      return [];
    }
  }

  append(record: PostDecisionAudit): void {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.file(), `${JSON.stringify(record)}\n`, "utf8");
  }

  /** Fixture: replace the journal contents. */
  reset(records: PostDecisionAudit[]): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(
      this.file(),
      records.map((record) => JSON.stringify(record)).join("\n") + (records.length > 0 ? "\n" : ""),
      "utf8",
    );
  }
}
