import type { CheckObservation, FeedView, ReviewSignal, SignalFeed } from "./types.js";

/**
 * One scripted poll result: the logical tick of the view, the head the
 * feed reports, and the signal and check batches it delivers.
 */
export interface FeedStep {
  tick: number;
  head: string;
  signals?: readonly ReviewSignal[];
  checks?: readonly CheckObservation[];
}

/**
 * A deterministic signal-feed double for tests. It replays `steps` in
 * order: the k-th call to {@link poll} returns the k-th step's tick,
 * head, and a copy of its batches (absent batches replay as empty).
 * Polls beyond the script keep reporting the last scripted head with no
 * new batches, advancing the tick by one per extra poll; an empty script
 * reports an empty head at tick 1, 2, 3, ….
 */
export class ScriptedSignalFeed implements SignalFeed {
  private readonly steps: readonly FeedStep[];
  private index = 0;

  constructor(steps: readonly FeedStep[]) {
    this.steps = steps;
  }

  /** How many times {@link poll} has been called. */
  get pollCount(): number {
    return this.index;
  }

  poll(): FeedView {
    const i = this.index;
    this.index += 1;
    if (this.steps.length === 0) {
      return { tick: i + 1, head: "", signals: [], checks: [] };
    }
    const step = this.steps[Math.min(i, this.steps.length - 1)];
    if (step === undefined) {
      return { tick: i + 1, head: "", signals: [], checks: [] };
    }
    const tick = i < this.steps.length ? step.tick : step.tick + (i - this.steps.length + 1);
    const signals = i < this.steps.length ? step.signals ?? [] : [];
    const checks = i < this.steps.length ? step.checks ?? [] : [];
    return {
      tick,
      head: step.head,
      signals: signals.map((signal) => ({ ...signal, author: { ...signal.author } })),
      checks: checks.map((observation) => ({ ...observation })),
    };
  }
}
