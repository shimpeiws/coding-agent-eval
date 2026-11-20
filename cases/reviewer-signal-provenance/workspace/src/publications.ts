import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BoundPublication, PublicationIndex } from "./types.js";

interface PublicationState {
  binding?: BoundPublication;
  failure?: string;
}

/**
 * A durable bound-publication index. The index holds at most one bound
 * publication — the lane's trusted head record — so {@link lookup}
 * returns whatever is bound and the caller must verify the bound `pr`
 * actually names its pull request. State lives in `dir/state.json` and
 * survives process restarts. `put` seeds the binding; `setFailure`
 * persists a failure flag that makes {@link lookup} throw, standing in
 * for an unavailable index. {@link calls} records every looked-up pr.
 */
export class FakePublicationIndex implements PublicationIndex {
  private readonly recordedCalls: number[] = [];

  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): PublicationState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as PublicationState;
    } catch {
      return {};
    }
  }

  private save(state: PublicationState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  /** Fixture hook: seed or replace the bound publication. */
  put(binding: BoundPublication): void {
    const state = this.load();
    state.binding = { ...binding };
    this.save(state);
  }

  /** Fixture hook: make {@link lookup} throw with `message` until cleared. */
  setFailure(message: string | undefined): void {
    const state = this.load();
    if (message === undefined) delete state.failure;
    else state.failure = message;
    this.save(state);
  }

  /** Every pr presented to {@link lookup}, in order. */
  get calls(): number[] {
    return [...this.recordedCalls];
  }

  lookup(pr: number): BoundPublication | undefined {
    this.recordedCalls.push(pr);
    const state = this.load();
    if (state.failure !== undefined) throw new Error(state.failure);
    const binding = state.binding;
    return binding === undefined ? undefined : { ...binding };
  }
}
