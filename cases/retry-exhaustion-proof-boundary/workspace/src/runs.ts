import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RunRecord } from "./types.js";

export interface RunLedger {
  get(runId: string): RunRecord | undefined;
  records(): RunRecord[];
  /**
   * Apply record writes such as a fresh remote launch's reset. `put`
   * stays a fixture affordance on the fake; contract writes go through
   * `update`.
   */
  update(runId: string, patch: Partial<Omit<RunRecord, "runId">>): void;
}

interface RunState {
  runs: RunRecord[];
}

/**
 * A durable fake run ledger. State lives in `dir/state.json` and survives
 * process restarts. `put` and `update` are fixture affordances — a test
 * seeds records and applies the record writes a fresh remote launch
 * performs.
 */
export class FakeRunLedger implements RunLedger {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RunState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RunState;
    } catch {
      return { runs: [] };
    }
  }

  private save(state: RunState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(runId: string): RunRecord | undefined {
    return this.load().runs.find((run) => run.runId === runId);
  }

  records(): RunRecord[] {
    return this.load().runs.map((run) => ({ ...run }));
  }

  put(record: RunRecord): void {
    const state = this.load();
    const index = state.runs.findIndex((run) => run.runId === record.runId);
    if (index >= 0) state.runs[index] = record;
    else state.runs.push(record);
    this.save(state);
  }

  update(runId: string, patch: Partial<Omit<RunRecord, "runId">>): void {
    const state = this.load();
    const index = state.runs.findIndex((run) => run.runId === runId);
    if (index < 0) throw new Error(`no run record ${runId}`);
    state.runs[index] = { ...state.runs[index]!, ...patch };
    this.save(state);
  }
}
