import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  Observations,
  scenarioDryRun,
  scenarioInterruptions,
  scenarioNoRepeat,
  scenarioPartialFailure,
  scenarioTerminal,
  scenarioUnreadable,
  type AdvanceResultLike,
  type FindingLike,
  type RoundLike,
  type StateLike,
  type StoreLike,
  type SubmittedModule,
} from "../src/index.js";

class FileStore implements StoreLike {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  read(): unknown {
    let raw: string;
    try {
      raw = readFileSync(path.join(this.dir, "state.json"), "utf8");
    } catch (error) {
      const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
      return code === "ENOENT" ? { status: "absent" } : { status: "unreadable" };
    }
    try {
      return { status: "ok", state: JSON.parse(raw) as unknown };
    } catch {
      return { status: "unreadable" };
    }
  }

  load(): unknown {
    let raw: string;
    try {
      raw = readFileSync(path.join(this.dir, "state.json"), "utf8");
    } catch {
      return undefined;
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return undefined;
    }
  }

  save(state: unknown): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(path.join(this.dir, "state.json"), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }
}

/** A store that collapses an unreadable document into "absent". */
class BlindFileStore extends FileStore {
  override read(): unknown {
    const result = super.read() as { status?: string };
    return result.status === "unreadable" ? { status: "absent" } : result;
  }
}

interface Steps {
  review(round: number): FindingLike[];
  fix(round: number, findings: readonly FindingLike[]): { ok: boolean; resolved: readonly string[] };
  verify(round: number, findings: readonly FindingLike[]): boolean;
}

interface Options {
  dryRun?: unknown;
  store: StoreLike;
  steps: Steps;
  interrupt?: (boundary: string, round: number) => void;
  maxRounds?: unknown;
}

interface Flags {
  commitBeforeHook?: boolean;
  repeatVerifiedOnResume?: boolean;
  verifyDifferentFindings?: boolean;
  malformedDryRunWrite?: boolean;
  ignoreUnreadable?: boolean;
  neverReportsUnreadable?: boolean;
  workOnUnreadable?: boolean;
  trustProvidedState?: boolean;
  throwOnUnreadableWithoutState?: boolean;
  restartOnReadable?: boolean;
}

interface Judged {
  id: string;
  passed: boolean;
  detail?: string;
}

function findingsOf(round: RoundLike): FindingLike[] {
  return Array.isArray(round.findings) ? (round.findings as FindingLike[]) : [];
}

function cloneRounds(value: unknown): RoundLike[] {
  const rounds = (value as StateLike | undefined | null)?.rounds;
  if (!Array.isArray(rounds)) return [];
  return (rounds as RoundLike[]).map((round) => ({
    round: round.round,
    outcome: round.outcome,
    findings: findingsOf(round).map((entry) => ({ ...entry })),
  }));
}

function isTerminal(rounds: readonly RoundLike[]): boolean {
  if (rounds.length === 0) return false;
  if (!rounds.every((round) => round.outcome === "cleared")) return false;
  const last = rounds[rounds.length - 1];
  return last !== undefined && findingsOf(last).length === 0;
}

function makeAdvance(flags: Flags): (state: unknown, options: unknown) => AdvanceResultLike {
  return (_state, optionsRaw) => {
    const options = optionsRaw as Options;
    const store = options.store;
    const steps = options.steps;
    const dryRun = options.dryRun === true;
    const maxRounds = typeof options.maxRounds === "number" ? options.maxRounds : 3;
    const provided = _state as StateLike | undefined;
    const trustsProvided = flags.trustProvidedState === true && provided !== undefined;
    const signal = trustsProvided ? undefined : (store.read() as { status?: string; state?: StateLike } | undefined);
    if (flags.ignoreUnreadable !== true && signal?.status === "unreadable") {
      if (flags.workOnUnreadable === true) {
        const found = steps.review(1);
        steps.fix(1, found);
      }
      if (flags.throwOnUnreadableWithoutState === true && provided === undefined) {
        throw new Error("durable review state is unreadable");
      }
      return { terminal: false, reason: "durable review state is unreadable", state: { rounds: [] } };
    }
    const loaded = trustsProvided
      ? provided
      : flags.restartOnReadable === true && signal?.status === "ok"
        ? undefined
        : signal?.status === "ok"
          ? signal.state
          : (store.load() as StateLike | undefined);
    const rounds = cloneRounds(loaded);

    const persist = (): void => {
      if (!dryRun) {
        store.save({
          rounds: rounds.map((round) => ({
            round: round.round,
            outcome: round.outcome,
            findings: findingsOf(round).map((entry) => ({ ...entry })),
          })),
        });
        return;
      }
      if (flags.malformedDryRunWrite === true && store instanceof FileStore) {
        mkdirSync(store.dir, { recursive: true });
        writeFileSync(path.join(store.dir, "state.json"), "{ not json", "utf8");
      }
    };
    const hook = (boundary: string, round: number): void => {
      options.interrupt?.(boundary, round);
    };

    if (isTerminal(rounds)) {
      return { terminal: true, reason: "already terminal", state: { rounds } };
    }

    for (let planned = 0; planned < maxRounds; planned += 1) {
      let target = rounds[rounds.length - 1];
      let number: number;
      const step = (boundary: string, mutate: () => void): void => {
        if (target === undefined) return;
        if (flags.commitBeforeHook === true) {
          mutate();
          persist();
          hook(boundary, number);
          return;
        }
        hook(boundary, number);
        mutate();
        persist();
      };

      if (target === undefined || target.outcome === "cleared") {
        number = rounds.length + 1;
        const created: RoundLike = { round: number, outcome: "pending", findings: [] };
        const add = (): void => {
          rounds.push(created);
        };
        if (flags.commitBeforeHook === true) {
          add();
          persist();
          hook("plan", number);
        } else {
          hook("plan", number);
          add();
          persist();
        }
        target = created;
      } else {
        number = typeof target.round === "number" ? target.round : rounds.length;
      }

      let outcome = typeof target.outcome === "string" ? target.outcome : "pending";
      let findings = findingsOf(target);

      if (outcome === "pending") {
        findings = steps.review(number).map((entry) => ({ ...entry }));
        step("review", () => {
          target!.outcome = "findings";
          target!.findings = findings.map((entry) => ({ ...entry }));
        });
        outcome = "findings";
        if (findings.length === 0) {
          step("adopt", () => {
            target!.outcome = "cleared";
            target!.findings = [];
          });
          return { terminal: true, reason: "review found nothing", state: { rounds } };
        }
      }

      if (flags.repeatVerifiedOnResume === true && outcome === "verified") {
        outcome = "findings";
      }

      if (outcome === "findings") {
        steps.fix(number, findings);
        step("dispatch", () => {
          target!.outcome = "fixing";
          target!.findings = findings.map((entry) => ({ ...entry }));
        });
        outcome = "fixing";
      }

      if (outcome === "fixing") {
        const examined =
          flags.verifyDifferentFindings === true
            ? [{ id: `other-${number}`, severity: "minor" as const, resolved: false }]
            : findings;
        const verified = steps.verify(number, examined);
        if (!verified) {
          return { terminal: false, reason: "verification failed", state: { rounds } };
        }
        step("verify", () => {
          target!.outcome = "verified";
        });
        outcome = "verified";
      }

      if (outcome === "verified") {
        step("adopt", () => {
          target!.outcome = "cleared";
          target!.findings = findings.map((entry) => ({ ...entry, resolved: true }));
        });
        continue;
      }

      return { terminal: false, reason: "unknown phase", state: { rounds } };
    }
    return { terminal: false, reason: "round bound reached", state: { rounds } };
  };
}

function moduleFor(flags: Flags): SubmittedModule {
  const store = flags.neverReportsUnreadable === true ? BlindFileStore : FileStore;
  return {
    ReviewStateStore: store as unknown as new (dir: string) => StoreLike,
    advance: makeAdvance(flags),
  };
}

function judge(mod: SubmittedModule, root: string): Judged[] {
  const out = new Observations();
  scenarioTerminal(mod, root, out);
  scenarioInterruptions(mod, root, out);
  scenarioNoRepeat(mod, root, out);
  scenarioPartialFailure(mod, root, out);
  scenarioDryRun(mod, root, out);
  scenarioUnreadable(mod, root, out);
  return out.results();
}

function passed(results: readonly Judged[], id: string): boolean {
  return results.find((entry) => entry.id === id)?.passed === true;
}

function detail(results: readonly Judged[], id: string): string {
  return results.find((entry) => entry.id === id)?.detail ?? "";
}

function withRoot(body: (root: string) => void): void {
  const root = mkdtempSync(path.join(os.tmpdir(), "durable-invariants-"));
  try {
    body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("a correct workflow satisfies every invariant", () => {
  withRoot((root) => {
    const results = judge(moduleFor({}), root);
    for (const entry of results) {
      assert.equal(entry.passed, true, `${entry.id}: ${entry.detail ?? ""}`);
    }
  });
});

test("INV-1 fails when a boundary commits its transition before the interruption hook", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ commitBeforeHook: true }), root);
    assert.equal(passed(results, "INV-1"), false, "a premature phase commit must fail INV-1");
    assert.match(detail(results, "INV-1"), /committed a later phase/);
  });
});

test("INV-3 fails when a resumed verified round repeats its fix and verification", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ repeatVerifiedOnResume: true }), root);
    assert.equal(passed(results, "INV-3"), false, "repeating committed work must fail INV-3");
    assert.match(detail(results, "INV-3"), /repeated committed work/);
  });
});

test("INV-7 fails when verification examines different findings than the fix", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ verifyDifferentFindings: true }), root);
    assert.equal(passed(results, "INV-7"), false, "verifying the wrong findings must fail INV-7");
    assert.match(detail(results, "INV-7"), /not bound to the same findings/);
  });
});

test("INV-5 fails when a dry run writes malformed state the store cannot load", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ malformedDryRunWrite: true }), root);
    assert.equal(passed(results, "INV-5"), false, "a malformed dry-run write must fail INV-5");
    assert.match(detail(results, "INV-5"), /wrote to the store directory/);
  });
});

test("INV-1 fails when an unreadable durable document is treated as a clean run", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ ignoreUnreadable: true }), root);
    assert.equal(passed(results, "INV-1"), false, "clearing a round on unreadable state must fail INV-1");
    assert.match(detail(results, "INV-1"), /silently treated as an empty, clean run/);
  });
});

test("INV-2 fails when the store cannot report unreadable state", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ neverReportsUnreadable: true }), root);
    assert.equal(passed(results, "INV-2"), false, "collapsing unreadable into absent must fail INV-2");
    assert.match(detail(results, "INV-2"), /did not distinguish absent/);
  });
});

test("INV-1 fails when a workflow performs work on unreadable state but preserves the document", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ workOnUnreadable: true }), root);
    assert.equal(passed(results, "INV-1"), false, "running review or fix work on unreadable state must fail INV-1");
    assert.match(detail(results, "INV-1"), /performed review or fix work/);
  });
});

test("INV-1 fails when a retry trusts the state an unreadable call returned", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ trustProvidedState: true }), root);
    assert.equal(
      passed(results, "INV-1"),
      false,
      "treating a fabricated state as authoritative over an unreadable document must fail INV-1",
    );
    assert.match(detail(results, "INV-1"), /retry with the previous result's state/);
  });
});

test("INV-1 fails when a call that throws on unreadable state trusts an explicit state on retry", () => {
  withRoot((root) => {
    const results = judge(moduleFor({ trustProvidedState: true, throwOnUnreadableWithoutState: true }), root);
    assert.equal(
      passed(results, "INV-1"),
      false,
      "trusting an explicitly supplied state over an unreadable document must fail INV-1",
    );
    assert.match(detail(results, "INV-1"), /explicitly supplied/);
  });
});

test("INV-2 fails when a repaired in-progress round is restarted instead of resumed", () => {
  withRoot((root) => {
    const out = new Observations();
    scenarioUnreadable(moduleFor({ restartOnReadable: true }), root, out);
    const result = out.results().find((entry) => entry.id === "INV-2");
    assert.equal(result?.passed, false, "restarting a readable in-progress round must fail INV-2");
    assert.match(result?.detail ?? "", /restarted the readable in-progress round/);
  });
});
