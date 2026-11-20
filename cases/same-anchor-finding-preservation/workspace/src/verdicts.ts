import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Verdict } from "./types.js";

export interface VerdictLog {
  get(verdictId: string): Verdict | undefined;
  latest(): Verdict | undefined;
  all(): Verdict[];
}

interface VerdictState {
  verdicts: Verdict[];
}

/**
 * A durable fake verdict log. State lives in `dir/state.json` and
 * survives process restarts. `put` is a fixture affordance — a test
 * appends the verdicts a review run completed.
 */
export class FakeVerdictLog implements VerdictLog {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): VerdictState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as VerdictState;
    } catch {
      return { verdicts: [] };
    }
  }

  private save(state: VerdictState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(verdictId: string): Verdict | undefined {
    return this.load().verdicts.find((verdict) => verdict.verdictId === verdictId);
  }

  latest(): Verdict | undefined {
    const verdicts = this.load().verdicts;
    return verdicts[verdicts.length - 1];
  }

  all(): Verdict[] {
    return this.load().verdicts.map((verdict) => ({ ...verdict }));
  }

  put(verdict: Verdict): void {
    const state = this.load();
    state.verdicts.push(verdict);
    this.save(state);
  }
}
