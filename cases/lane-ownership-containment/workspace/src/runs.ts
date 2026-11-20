import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { InjectedStoreError, type RunRecord, type StoreHooks } from "./types.js";

interface RunState {
  runs: Record<string, RunRecord>;
}

/**
 * A durable fake run ledger. A run with `state: "dead"` is an open run
 * whose actor is dead; `state: "live"` is being driven right now;
 * `state: "finished"` is closed.
 */
export class RunLedger {
  constructor(
    private readonly dir: string,
    private readonly hooks?: StoreHooks,
  ) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RunState {
    try {
      const parsed = JSON.parse(readFileSync(this.stateFile(), "utf8")) as RunState;
      return { runs: parsed.runs ?? {} };
    } catch {
      return { runs: {} };
    }
  }

  private save(state: RunState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(runId: string): RunRecord | undefined {
    const run = this.load().runs[runId];
    return run === undefined ? undefined : { ...run };
  }

  list(): RunRecord[] {
    return Object.values(this.load().runs).map((run) => ({ ...run }));
  }

  forCard(cardId: string): RunRecord[] {
    return this.list().filter((run) => run.cardId === cardId);
  }

  /** Seed or overwrite a run — both fixture seeding and launches go through here. */
  put(run: RunRecord): void {
    if (this.hooks?.failWrite?.("runs", "put") === true) {
      throw new InjectedStoreError("injected fault on runs.put");
    }
    this.hooks?.beforeWrite?.("runs", "put");
    const state = this.load();
    state.runs[run.runId] = { ...run };
    this.save(state);
  }
}
