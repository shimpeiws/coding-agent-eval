import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { existsSync } from "node:fs";
import { InjectedStoreError, type LedgerEvent, type StoreHooks } from "./types.js";

/**
 * A durable append-only event log, one JSON object per line in
 * `dir/state.jsonl`. `append` assigns the next `seq`. The log records
 * the actor each caller supplies; it does not authenticate authorship
 * beyond that field.
 */
export class EventLog {
  constructor(
    private readonly dir: string,
    private readonly hooks?: StoreHooks,
  ) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  all(): LedgerEvent[] {
    let text: string;
    try {
      text = readFileSync(this.file(), "utf8");
    } catch {
      return [];
    }
    return text
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as LedgerEvent);
  }

  append(event: Omit<LedgerEvent, "seq">): number {
    if (this.hooks?.failWrite?.("events", "append") === true) {
      throw new InjectedStoreError("injected fault on events.append");
    }
    this.hooks?.beforeWrite?.("events", "append");
    const seq = (this.all().at(-1)?.seq ?? 0) + 1;
    mkdirSync(this.dir, { recursive: true });
    if (!existsSync(this.file())) writeFileSync(this.file(), "", "utf8");
    appendFileSync(this.file(), `${JSON.stringify({ seq, ...event })}\n`, "utf8");
    return seq;
  }
}
