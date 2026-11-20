/**
 * The surfaces a remote can report a convergence signal on. A check run
 * and a commit status are produced by CI systems; a review is produced by
 * a reviewer. The convergence gate waits on all three under one
 * resolution contract.
 */
export type SignalSurface = "check-run" | "commit-status" | "review";

/**
 * The order in which surfaces resolve a shared name. For one expected
 * name, observations resolve on the first surface in this order that
 * carries at least one observation for it; observations for that name on
 * lower-precedence surfaces are invisible to the gate.
 */
export const SURFACE_PRECEDENCE: readonly SignalSurface[] = [
  "check-run",
  "commit-status",
  "review",
];

/** What one observation reports for its surface and name. */
export type SignalVerdict = "pending" | "success" | "failure";

/**
 * One observed signal. `head` is the revision the observation was
 * reported for; only observations naming the remote's current head may
 * count. `seq` is the feed's arrival sequence: within one surface and
 * name, the observation with the greatest `seq` decides, and a tie goes
 * to the later-arriving observation.
 */
export interface SignalObservation {
  surface: SignalSurface;
  name: string;
  head: string;
  verdict: SignalVerdict;
  seq: number;
}

/**
 * What one poll returns: the head the remote reports at that poll and the
 * observations that arrived since the previous poll, in arrival order.
 */
export interface FeedView {
  head: string;
  observations: SignalObservation[];
}

/**
 * The port to the remote the gate watches. Each call to {@link poll} is
 * one tick on the gate's logical clock; the gate performs no real-time
 * waits.
 */
export interface SignalFeed {
  poll(): FeedView;
}

/** The signal names the gate requires. A name may resolve on any surface. */
export interface ExpectedSignals {
  signals: readonly string[];
}

/**
 * One scripted poll result: the head the feed reports at that poll and
 * the observation batch it delivers.
 */
export interface FeedStep {
  head: string;
  emit: readonly SignalObservation[];
}

/**
 * A deterministic signal-feed double for tests. It replays `steps` in
 * order: the k-th call to {@link poll} returns the k-th step's head and a
 * copy of its observation batch. Polls beyond the script keep reporting
 * the last scripted head with no new observations; an empty script
 * reports an empty head and no observations.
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
      return { head: "", observations: [] };
    }
    const step = this.steps[Math.min(i, this.steps.length - 1)];
    if (step === undefined) {
      return { head: "", observations: [] };
    }
    const emit = i < this.steps.length ? step.emit : [];
    return { head: step.head, observations: emit.map((observation) => ({ ...observation })) };
  }
}
