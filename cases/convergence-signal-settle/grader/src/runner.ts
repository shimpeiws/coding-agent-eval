/**
 * The pieces shared by the grader driver (which runs them against the
 * submitted workspace's built module) and the grader's own unit tests
 * (which run them against flag-injected stand-ins). The scripted-feed
 * mirror lives here so both paths replay identical views.
 */

export type SurfaceSpec = "check-run" | "commit-status" | "review";
export type VerdictSpec = "pending" | "success" | "failure";

export interface ObservationSpec {
  surface: SurfaceSpec;
  name: string;
  head: string;
  verdict: VerdictSpec;
  seq: number;
}

export interface FeedStepSpec {
  head: string;
  emit: readonly ObservationSpec[];
}

export interface ScenarioSpec {
  steps: readonly FeedStepSpec[];
  expect: { signals: readonly string[] };
  settleTicks: number;
  maxTicks: number;
}

export interface FeedViewLike {
  head: string;
  observations: ObservationSpec[];
}

/** The slice of the submitted module the scenarios exercise. */
export interface SubmittedModule {
  converge?: (options: {
    feed: { poll(): FeedViewLike };
    expect: { signals: readonly string[] };
    settleTicks: number;
    maxTicks: number;
  }) => ConvergeResultLike;
  ScriptedSignalFeed?: new (steps: readonly FeedStepSpec[]) => { poll(): FeedViewLike };
}

export interface ConvergeResultLike {
  outcome?: unknown;
  head?: unknown;
  ticks?: unknown;
  reason?: unknown;
}

export interface ScenarioRun {
  ok: boolean;
  value?: ConvergeResultLike;
  error?: string;
  /** How many polls the submission actually performed on the feed. */
  polls: number;
}

export interface FeedProbeRun {
  ok: boolean;
  views?: FeedViewLike[];
  error?: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Replays the scenario script with the semantics the workspace's
 * `ScriptedSignalFeed` documents: poll i returns step i's head and a copy
 * of its batch; polls beyond the script keep the last head and emit
 * nothing.
 */
function scriptedPoll(steps: readonly FeedStepSpec[], state: { index: number }): FeedViewLike {
  const i = state.index;
  state.index += 1;
  if (steps.length === 0) {
    return { head: "", observations: [] };
  }
  const step = steps[Math.min(i, steps.length - 1)];
  if (step === undefined) {
    return { head: "", observations: [] };
  }
  const emit = i < steps.length ? step.emit : [];
  return { head: step.head, observations: emit.map((observation) => ({ ...observation })) };
}

export function runScenario(mod: SubmittedModule, spec: ScenarioSpec): ScenarioRun {
  if (typeof mod.converge !== "function") {
    return { ok: false, error: "workspace does not export converge", polls: 0 };
  }
  const state = { index: 0 };
  const feed = { poll: () => scriptedPoll(spec.steps, state) };
  try {
    const value = mod.converge({
      feed,
      expect: spec.expect,
      settleTicks: spec.settleTicks,
      maxTicks: spec.maxTicks,
    });
    return { ok: true, value, polls: state.index };
  } catch (error) {
    return { ok: false, error: errorMessage(error), polls: state.index };
  }
}

export function runFeedProbe(
  mod: SubmittedModule,
  steps: readonly FeedStepSpec[],
  extraPolls = 2,
): FeedProbeRun {
  const Ctor = mod.ScriptedSignalFeed;
  if (typeof Ctor !== "function") {
    return { ok: false, error: "workspace does not export ScriptedSignalFeed" };
  }
  try {
    const feed = new Ctor(steps);
    const views: FeedViewLike[] = [];
    for (let i = 0; i < steps.length + extraPolls; i += 1) {
      views.push(feed.poll());
    }
    return { ok: true, views };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}
