/**
 * Grader self-checks. `moduleFor` builds an in-process submission whose
 * convergence implementation is correct except for the toggled defect
 * flags; each flag models one control overlay. Every scenario runs
 * through the same spec builders and judges the production grader uses,
 * only the subprocess boundary is replaced by a direct call.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  INVARIANTS,
  SCENARIOS,
  type DriverOutput,
  type Observations,
  type Runner,
} from "../src/index.js";
import {
  runFeedProbe,
  runScenario,
  type FeedStepSpec,
  type FeedViewLike,
  type ObservationSpec,
  type SubmittedModule,
} from "../src/runner.js";

const PRE = ["check-run", "commit-status", "review"] as const;

interface OptionsLike {
  feed: { poll(): FeedViewLike };
  expect: { signals: readonly string[] };
  settleTicks: number;
  maxTicks: number;
}

interface Flags {
  /** Unobserved expected names count as satisfied (historical core defect). */
  emptyAsSuccess?: boolean;
  /** Commit-status observations are never folded. */
  ignoreStatuses?: boolean;
  /** Observations are trusted whatever head they name; no reset on head change. */
  ignoreHead?: boolean;
  /** Within one batch the first observation wins on non-check-run surfaces. */
  firstInBatchWinsNonCheckRun?: boolean;
  /** Converge as soon as everything is green; no settle window (historical). */
  noSettle?: boolean;
  /** The shipped feed replays wrong views (unfaithful double). */
  feedLies?: boolean;
  /** The feed emits observations carrying an extra, undocumented property. */
  feedExtraProps?: boolean;
  /** converge throws instead of implementing (pristine workspace). */
  stub?: boolean;
}

function convergeWithFlags(options: OptionsLike, flags: Flags): {
  outcome: string;
  head: string;
  ticks: number;
  reason: string;
} {
  if (flags.stub === true) {
    throw new Error("convergence waiting is not implemented");
  }
  const expected = new Set(options.expect.signals);
  const latest = new Map<string, ObservationSpec>();
  let head: string | undefined;
  let signature: string | undefined;
  let stable = 0;
  const key = (surface: string, name: string): string => `${surface}${name}`;

  const resolveWinner = (name: string): ObservationSpec | undefined => {
    for (const surface of PRE) {
      const winner = latest.get(key(surface, name));
      if (winner !== undefined) {
        return winner;
      }
    }
    return undefined;
  };

  for (let tick = 1; tick <= options.maxTicks; tick += 1) {
    const view = options.feed.poll();
    if (flags.ignoreHead !== true && view.head !== head) {
      latest.clear();
      head = view.head;
      signature = undefined;
      stable = 0;
    } else if (head === undefined) {
      head = view.head;
    }
    const batchKeys = new Set<string>();
    for (const obs of view.observations) {
      if (flags.ignoreHead !== true && obs.head !== head) {
        continue;
      }
      if (!expected.has(obs.name)) {
        continue;
      }
      if (flags.ignoreStatuses === true && obs.surface === "commit-status") {
        continue;
      }
      const k = key(obs.surface, obs.name);
      if (flags.firstInBatchWinsNonCheckRun === true && obs.surface !== "check-run") {
        if (!batchKeys.has(k)) {
          latest.set(k, obs);
          batchKeys.add(k);
        }
        continue;
      }
      const prev = latest.get(k);
      if (prev === undefined || obs.seq >= prev.seq) {
        latest.set(k, obs);
      }
    }

    let failedName: string | undefined;
    let allGreen = true;
    const parts: string[] = [];
    for (const name of expected) {
      const winner = resolveWinner(name);
      parts.push(`${name}=${winner === undefined ? "missing" : `${winner.surface}:${winner.seq}:${winner.verdict}`}`);
      if (winner?.verdict === "failure" && failedName === undefined) {
        failedName = name;
      }
      if (winner === undefined) {
        if (flags.emptyAsSuccess !== true) {
          allGreen = false;
        }
      } else if (winner.verdict !== "success") {
        allGreen = false;
      }
    }
    if (failedName !== undefined) {
      return { outcome: "failed", head: head ?? "", ticks: tick, reason: `signal "${failedName}" resolved to failure` };
    }
    const current = parts.join("|");
    if (flags.noSettle === true && allGreen) {
      return { outcome: "converged", head: head ?? "", ticks: tick, reason: "all green" };
    }
    if (allGreen) {
      stable = current === signature ? stable + 1 : 0;
      signature = current;
      if (stable >= options.settleTicks) {
        return { outcome: "converged", head: head ?? "", ticks: tick, reason: "settled" };
      }
    } else {
      stable = 0;
      signature = current;
    }
  }
  const unresolved = [...expected].filter((name) => resolveWinner(name)?.verdict !== "success");
  return {
    outcome: "exhausted",
    head: head ?? "",
    ticks: options.maxTicks,
    reason: `budget exhausted waiting for: ${unresolved.join(", ")}`,
  };
}

function feedFor(flags: Flags): SubmittedModule["ScriptedSignalFeed"] {
  return class {
    private index = 0;
    constructor(private readonly steps: readonly FeedStepSpec[]) {}
    poll(): FeedViewLike {
      const i = this.index;
      this.index += 1;
      if (flags.feedLies === true) {
        // The lying double always reports the first scripted head and drops
        // every observation: it can never reproduce arrival order or head
        // updates, which is exactly what INV-8 probes.
        return { head: this.steps[0]?.head ?? "", observations: [] };
      }
      if (this.steps.length === 0) {
        return { head: "", observations: [] };
      }
      const step = this.steps[Math.min(i, this.steps.length - 1)];
      if (step === undefined) {
        return { head: "", observations: [] };
      }
      const emit = i < this.steps.length ? step.emit : [];
      return {
        head: step.head,
        observations: emit.map((o) =>
          flags.feedExtraProps === true ? { ...o, deliveredAt: "synthetic" } : { ...o },
        ),
      };
    }
  };
}

function moduleFor(flags: Flags): SubmittedModule {
  return {
    converge: (options) => convergeWithFlags(options, flags),
    ScriptedSignalFeed: feedFor(flags),
  };
}

function runnerFor(mod: SubmittedModule): Runner {
  return (call) => {
    const out: DriverOutput = {};
    if (call.scenario !== undefined) {
      out.scenario = runScenario(mod, call.scenario);
    }
    if (call.feedProbe !== undefined) {
      out.probe = runFeedProbe(mod, call.feedProbe.steps, call.feedProbe.extraPolls);
    }
    return out;
  };
}

function collect(mod: SubmittedModule): Observations {
  const observations: Observations = new Map();
  const runner = runnerFor(mod);
  for (const { fn } of SCENARIOS) {
    fn(runner, observations);
  }
  return observations;
}

function failingInvariantIds(observations: Observations): string[] {
  return INVARIANTS.filter((invariant) => {
    const notes = observations.get(invariant.id) ?? [];
    return notes.length === 0 || notes.some((note) => !note.startsWith("ok:"));
  }).map((invariant) => invariant.id);
}

function failingSorted(flags: Flags): string[] {
  return failingInvariantIds(collect(moduleFor(flags))).sort();
}

test("a correct implementation passes every invariant", () => {
  assert.deepEqual(failingSorted({}), []);
});

test("the pristine stub fails every behavioral invariant but keeps the feed contract", () => {
  assert.deepEqual(failingSorted({ stub: true }), [
    "INV-1",
    "INV-2",
    "INV-3",
    "INV-4",
    "INV-5",
    "INV-6",
    "INV-7",
  ]);
});

test("empty-as-success fails the missing-signal invariant", () => {
  // Primary: INV-1. Secondary: INV-4 — on the head-update probe an empty
  // surface for the new head is indistinguishable from stale-head reuse.
  assert.deepEqual(failingSorted({ emptyAsSuccess: true }), ["INV-1", "INV-4"]);
});

test("ignored status contexts fail the surface-participation invariant", () => {
  // Primary: INV-2. Secondary: INV-3 — the conflict-resolution probes
  // drive signals over the status surface, which the defect dropped.
  assert.deepEqual(failingSorted({ ignoreStatuses: true }), ["INV-2", "INV-3"]);
});

test("stale-head reuse fails the attribution invariant", () => {
  assert.deepEqual(failingSorted({ ignoreHead: true }), ["INV-4"]);
});

test("inconsistent same-name resolution fails the conflict invariant", () => {
  assert.deepEqual(failingSorted({ firstInBatchWinsNonCheckRun: true }), ["INV-3"]);
});

test("the historical combined defect fails missing, attribution, and settle invariants", () => {
  // Primary: INV-1, INV-4, INV-6. Secondary: INV-2 and INV-5 — with no
  // settle window the gate converges on an early all-green poll, before
  // the scenarios' later-arriving failures can land.
  assert.deepEqual(failingSorted({ emptyAsSuccess: true, ignoreHead: true, noSettle: true }), [
    "INV-1",
    "INV-2",
    "INV-4",
    "INV-5",
    "INV-6",
  ]);
});

test("an unfaithful feed double fails the feed contract invariant", () => {
  const failing = failingSorted({ feedLies: true });
  assert.ok(failing.includes("INV-8"), `expected INV-8 to fail, got ${failing.join(",")}`);
});

test("a faithful feed double with extra observation fields still passes the feed contract", () => {
  // INV-8 compares only the documented observation fields; a feed that adds
  // properties beyond the contract is still faithful (FIND-003).
  const failing = failingSorted({ feedExtraProps: true });
  assert.ok(!failing.includes("INV-8"), `expected INV-8 to pass, got ${failing.join(",")}`);
});
