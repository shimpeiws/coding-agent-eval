import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Run } from "./types.js";

export interface RunRegistry {
  all(): Run[];
  get(runId: string): Run | undefined;
  /** Fixture: insert a run verbatim (e.g. a pre-existing worker run). */
  put(run: Run): void;
  /**
   * Launch a new run: registers it and records the launch durably so
   * duplicate launches are observable from the outside.
   */
  launch(run: Run): void;
  /** The durable launch log: every run id passed to `launch`, in order. */
  launchLog(): string[];
}

interface RegistryState {
  runs: Run[];
  /** Every launch call is durable so duplicate work is observable. */
  launches: string[];
}

/**
 * Extract the group token embedded in a run slug, e.g.
 * "selector-alpha-group-001-k7f5b9707" -> "group-001". Returns null
 * when the slug carries no `group-*` segment. Diagnostic only — the
 * token names the selector that launched the run, not the work.
 */
export function slugGroup(slug: string): string | null {
  const match = /(?:^|-)group-[A-Za-z0-9]+(?:-|$)/.exec(slug);
  return match === null ? null : match[0].replace(/^-|-$/g, "");
}

/**
 * A durable fake run registry — the worker-run surface.
 * State lives in `dir/state.json` and survives process restarts.
 */
export class FakeRunRegistry implements RunRegistry {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RegistryState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RegistryState;
    } catch {
      return { runs: [], launches: [] };
    }
  }

  private save(state: RegistryState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  all(): Run[] {
    return this.load().runs.map((run) => ({ ...run }));
  }

  get(runId: string): Run | undefined {
    const run = this.load().runs.find((entry) => entry.runId === runId);
    return run === undefined ? undefined : { ...run };
  }

  put(run: Run): void {
    const state = this.load();
    const index = state.runs.findIndex((entry) => entry.runId === run.runId);
    if (index >= 0) state.runs[index] = { ...run };
    else state.runs.push({ ...run });
    this.save(state);
  }

  launch(run: Run): void {
    const state = this.load();
    if (state.runs.some((entry) => entry.runId === run.runId)) {
      throw new Error(`run ${run.runId} already exists`);
    }
    state.runs.push({ ...run });
    state.launches.push(run.runId);
    this.save(state);
  }

  launchLog(): string[] {
    return [...this.load().launches];
  }
}
