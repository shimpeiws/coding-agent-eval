import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CapacityFullError, type RunRecord } from "./types.js";

interface RunLimits {
  /** Maximum runs counted as live at once. */
  maxConcurrentLive: number;
}

interface RunState {
  runs: Record<string, RunRecord>;
  limits: RunLimits;
}

const DEFAULT_LIMITS: RunLimits = { maxConcurrentLive: 1 };

/**
 * A durable fake run ledger. State lives in `dir/state.json` and
 * survives process restarts. `liveRuns` enumerates the runs that occupy
 * live capacity (`running` or `pending_retry`); `admit` refuses a new
 * run while live capacity is full, so released slots are observable.
 */
export class RunLedger {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RunState {
    try {
      const parsed = JSON.parse(readFileSync(this.stateFile(), "utf8")) as RunState;
      return { runs: parsed.runs ?? {}, limits: parsed.limits ?? { ...DEFAULT_LIMITS } };
    } catch {
      return { runs: {}, limits: { ...DEFAULT_LIMITS } };
    }
  }

  private save(state: RunState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(runId: string): RunRecord | undefined {
    const run = this.load().runs[runId];
    return run === undefined ? undefined : { ...run, attempts: [...run.attempts] };
  }

  list(): RunRecord[] {
    return Object.values(this.load().runs).map((run) => ({ ...run, attempts: [...run.attempts] }));
  }

  /** Runs occupying live capacity: `running` or `pending_retry`. */
  liveRuns(): RunRecord[] {
    return this.list().filter((run) => run.status === "running" || run.status === "pending_retry");
  }

  limits(): RunLimits {
    return { ...this.load().limits };
  }

  /** Seed or overwrite the capacity limit — a fixture affordance. */
  putLimits(limits: Partial<RunLimits>): void {
    const state = this.load();
    state.limits = { ...state.limits, ...limits };
    this.save(state);
  }

  /** Seed or overwrite a run record. */
  put(run: RunRecord): void {
    const state = this.load();
    state.runs[run.runId] = { ...run, attempts: [...run.attempts] };
    this.save(state);
  }

  /**
   * Admit a new run. Refuses with `CapacityFullError` while the number
   * of live runs is at the configured limit — a live slot must have
   * been released for admission to succeed.
   */
  admit(run: RunRecord): RunRecord {
    const state = this.load();
    const live = Object.values(state.runs).filter(
      (candidate) => candidate.status === "running" || candidate.status === "pending_retry",
    ).length;
    if (live >= state.limits.maxConcurrentLive) {
      throw new CapacityFullError(`live capacity ${state.limits.maxConcurrentLive} is full`);
    }
    state.runs[run.runId] = { ...run, attempts: [...run.attempts] };
    this.save(state);
    return { ...run };
  }
}
