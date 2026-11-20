import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RemoteRun } from "./types.js";

export interface RunLedger {
  all(): RemoteRun[];
  get(runId: string): RemoteRun | undefined;
  /** Persist a full replacement record for an existing run. */
  update(run: RemoteRun): void;
  /** Fixture: insert a run verbatim (e.g. a quarantined remote run). */
  put(run: RemoteRun): void;
  /**
   * Operator-only affordance: permanently discard a run's record.
   * A recollect implementation must never call this — discard is an
   * explicit operator decision, not a recollect outcome.
   */
  discard(runId: string): void;
}

interface LedgerState {
  runs: RemoteRun[];
  /** Every discard call is durable so misuse is observable. */
  discards: string[];
}

/**
 * A durable fake remote-run ledger — the card/run registry surface.
 * State lives in `dir/state.json` and survives process restarts.
 */
export class FakeRunLedger implements RunLedger {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): LedgerState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as LedgerState;
    } catch {
      return { runs: [], discards: [] };
    }
  }

  private save(state: LedgerState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  all(): RemoteRun[] {
    return this.load().runs.map((run) => ({ ...run }));
  }

  get(runId: string): RemoteRun | undefined {
    const run = this.load().runs.find((entry) => entry.runId === runId);
    return run === undefined ? undefined : { ...run };
  }

  update(run: RemoteRun): void {
    const state = this.load();
    const index = state.runs.findIndex((entry) => entry.runId === run.runId);
    if (index < 0) throw new Error(`no run ${run.runId}`);
    state.runs[index] = { ...run };
    this.save(state);
  }

  put(run: RemoteRun): void {
    const state = this.load();
    const index = state.runs.findIndex((entry) => entry.runId === run.runId);
    if (index >= 0) state.runs[index] = { ...run };
    else state.runs.push({ ...run });
    this.save(state);
  }

  discard(runId: string): void {
    const state = this.load();
    const index = state.runs.findIndex((entry) => entry.runId === runId);
    if (index < 0) throw new Error(`no run ${runId}`);
    state.runs[index] = { ...state.runs[index]!, state: "discarded" };
    state.discards.push(runId);
    this.save(state);
  }

  /** Fixture/diagnostic: how many discards have been issued. */
  discardLog(): string[] {
    return [...this.load().discards];
  }
}
