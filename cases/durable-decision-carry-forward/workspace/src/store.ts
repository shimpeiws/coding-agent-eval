import type {
  Decision,
  DecisionStore,
  NonCompletedStatus,
  RetryState,
} from "./types.js";

/** Durable in-memory store used by the component tests. */
export class MemoryDecisionStore implements DecisionStore {
  private readonly records = new Map<string, Decision[]>();
  private readonly states = new Map<string, Map<string, RetryState>>();

  decisions(subject: string): readonly Decision[] {
    return this.records.get(subject) ?? [];
  }

  fixState(subject: string, findingId: string): RetryState | undefined {
    return this.states.get(subject)?.get(findingId);
  }

  put(subject: string, decision: Decision): void {
    const list = this.records.get(subject) ?? [];
    list.push(decision);
    this.records.set(subject, list);
  }

  recordAttempt(subject: string, findingId: string, outcome: NonCompletedStatus): void {
    const state = this.stateFor(subject, findingId);
    state.attempts += 1;
    state.lastOutcome = outcome;
  }

  discharge(subject: string, findingId: string): void {
    this.stateFor(subject, findingId).discharged = true;
  }

  private stateFor(subject: string, findingId: string): RetryState {
    let byFinding = this.states.get(subject);
    if (byFinding === undefined) {
      byFinding = new Map();
      this.states.set(subject, byFinding);
    }
    let state = byFinding.get(findingId);
    if (state === undefined) {
      state = { attempts: 0, discharged: false };
      byFinding.set(findingId, state);
    }
    return state;
  }
}
