import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RunRecord } from "./types.js";

interface RunState {
  runs: Record<string, RunRecord>;
}

/**
 * A durable local run ledger. State lives in `dir/state.json` and survives
 * process restarts. `put` is an upsert used both for fixture seeding and
 * for persisting updates; attempt `history` is append-only.
 */
export class RunLedger {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RunState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RunState;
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
    return run === undefined ? undefined : { ...run, publish: { ...run.publish }, history: run.history.map((h) => ({ ...h })) };
  }

  all(): RunRecord[] {
    return Object.values(this.load().runs).map((run) => ({
      ...run,
      publish: { ...run.publish },
      history: run.history.map((h) => ({ ...h })),
    }));
  }

  put(run: RunRecord): void {
    const state = this.load();
    state.runs[run.runId] = { ...run, publish: { ...run.publish }, history: run.history.map((h) => ({ ...h })) };
    this.save(state);
  }
}
