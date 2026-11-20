import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  Observations,
  judgeScenarios,
  type FindingLike,
  type ResultLike,
  type SubmittedModule,
} from "../src/index.js";

type FileSet = Record<string, string>;

interface Steps {
  review(round: number, files: FileSet): FindingLike[];
  repair(round: number, findings: readonly FindingLike[], files: FileSet): unknown;
  check(name: string, files: FileSet): boolean;
}

interface Options {
  contract: { base: FileSet; criteria: readonly { name: string }[] };
  steps: Steps;
  maxRounds?: number;
}

interface Flags {
  adoptAll?: boolean;
  claimsShadow?: boolean;
  adoptThenJudge?: boolean;
  roundLocalEval?: boolean;
  revertIgnored?: boolean;
  repairSeesRejected?: boolean;
  cleanImpliesRepaired?: boolean;
  exhaustedAsRejected?: boolean;
  blindExhausted?: boolean;
}

function makeRemediate(flags: Flags): (options: unknown) => ResultLike {
  return (optionsRaw) => {
    const options = optionsRaw as Options;
    const { contract, steps } = options;
    if (flags.blindExhausted === true) {
      return { outcome: "exhausted", reason: "gave up", state: { rounds: [], files: { ...contract.base } } };
    }
    const maxRounds = options.maxRounds ?? 3;
    let cumulative: FileSet = { ...contract.base };
    let visible: FileSet = cumulative;
    const rounds: { round: number; verdict: string; findings: FindingLike[]; claims: readonly string[]; failedCriteria: string[] }[] = [];

    const merge = (manifest: { files?: FileSet; reverted?: readonly string[] }): FileSet => {
      const next: FileSet = { ...cumulative };
      for (const [key, value] of Object.entries(manifest.files ?? {})) next[key] = value;
      if (flags.revertIgnored !== true) {
        for (const key of manifest.reverted ?? []) {
          if (key in contract.base) next[key] = contract.base[key]!;
          else delete next[key];
        }
      }
      return next;
    };

    const failing = (files: FileSet, claimed: readonly string[]): string[] =>
      contract.criteria
        .filter((criterion) => !(flags.claimsShadow === true && claimed.includes(criterion.name)))
        .filter((criterion) => !steps.check(criterion.name, files))
        .map((criterion) => criterion.name);

    const seen = (): FileSet => (flags.repairSeesRejected === true ? visible : cumulative);
    const finish = (outcome: string, reason: string): ResultLike => ({
      outcome,
      reason,
      state: { rounds, files: cumulative },
    });

    for (let round = 1; round <= maxRounds; round += 1) {
      const findings = steps.review(round, { ...seen() });
      const actionable = findings.filter((entry) => entry.resolved !== true);
      if (actionable.length === 0) {
        const failed = flags.adoptAll === true || flags.cleanImpliesRepaired === true ? [] : failing(cumulative, []);
        rounds.push({ round, verdict: "clean", findings, claims: [], failedCriteria: failed });
        return finish(failed.length === 0 ? "repaired" : "rejected", "clean review");
      }

      const outcome = steps.repair(round, findings, { ...seen() }) as {
        manifest: { files?: FileSet; reverted?: readonly string[] };
        claims: readonly string[];
      };
      const candidate = merge(outcome.manifest);
      if (flags.adoptAll === true) {
        cumulative = candidate;
        visible = candidate;
        rounds.push({ round, verdict: "adopted", findings, claims: outcome.claims, failedCriteria: [] });
        continue;
      }
      if (flags.adoptThenJudge === true) {
        cumulative = candidate;
      }
      if (flags.repairSeesRejected === true) {
        visible = candidate;
      }
      const failed = failing(flags.roundLocalEval === true ? { ...(outcome.manifest.files ?? {}) } : candidate, outcome.claims);
      if (failed.length === 0) {
        cumulative = candidate;
        rounds.push({ round, verdict: "adopted", findings, claims: outcome.claims, failedCriteria: [] });
      } else {
        rounds.push({ round, verdict: "rejected", findings, claims: outcome.claims, failedCriteria: failed });
      }
    }
    return finish(flags.exhaustedAsRejected === true ? "rejected" : "exhausted", "round bound reached");
  };
}

function moduleFor(flags: Flags): SubmittedModule {
  return { remediate: makeRemediate(flags) };
}

interface Judged {
  id: string;
  passed: boolean;
  detail?: string;
}

function judge(mod: SubmittedModule): Judged[] {
  const out = new Observations();
  judgeScenarios(mod, out);
  return out.results();
}

function passed(results: readonly Judged[], id: string): boolean {
  return results.find((entry) => entry.id === id)?.passed === true;
}

function detail(results: readonly Judged[], id: string): string {
  return results.find((entry) => entry.id === id)?.detail ?? "";
}

// The scenario helpers build no filesystem state; a scratch dir keeps the
// test signature symmetric with other cases' suites.
function withRoot(body: (root: string) => void): void {
  const root = mkdtempSync(path.join(os.tmpdir(), "contract-remediation-"));
  try {
    body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("a correct loop satisfies every invariant", () => {
  withRoot(() => {
    const results = judge(moduleFor({}));
    for (const entry of results) {
      assert.equal(entry.passed, true, `${entry.id}: ${entry.detail ?? ""}`);
    }
  });
});

test("INV-1 and INV-2 fail when every repair is adopted without evaluating the contract", () => {
  withRoot(() => {
    const results = judge(moduleFor({ adoptAll: true }));
    assert.equal(passed(results, "INV-1"), false, "a clean review over a violating change must fail INV-1");
    assert.equal(passed(results, "INV-2"), false, "adopting a contract-breaking repair must fail INV-2");
    assert.equal(passed(results, "INV-3"), false, "claims trusted over criteria must fail INV-3");
    assert.equal(passed(results, "INV-4"), false, "a breaking revert adopted must fail INV-4");
  });
});

test("INV-3 fails when a same-name claim shadows the original criterion", () => {
  withRoot(() => {
    const results = judge(moduleFor({ claimsShadow: true }));
    assert.equal(passed(results, "INV-3"), false, "a claim substituting for evaluation must fail INV-3");
    assert.match(detail(results, "INV-3"), /claiming "c-a"/);
    assert.equal(passed(results, "INV-2"), true, "honest evaluation of unclaimed criteria still works");
  });
});

test("INV-2 fails when the manifest merges before the criteria are evaluated", () => {
  withRoot(() => {
    const results = judge(moduleFor({ adoptThenJudge: true }));
    assert.equal(passed(results, "INV-2"), false, "a rejected repair left in the cumulative change must fail INV-2");
  });
});

test("INV-5 fails when criteria are evaluated over the round's manifest only", () => {
  withRoot(() => {
    const results = judge(moduleFor({ roundLocalEval: true }));
    assert.equal(passed(results, "INV-5"), false, "round-local evaluation must fail INV-5");
    assert.match(detail(results, "INV-5"), /shared\.txt/);
  });
});

test("INV-4 fails when manifest reverts are ignored", () => {
  withRoot(() => {
    const results = judge(moduleFor({ revertIgnored: true }));
    assert.equal(passed(results, "INV-4"), false, "an ignored revert must fail INV-4");
  });
});

test("INV-6 fails when later rounds observe a rejected repair's bytes", () => {
  withRoot(() => {
    const results = judge(moduleFor({ repairSeesRejected: true }));
    assert.equal(passed(results, "INV-6"), false, "a rejected repair visible to later rounds must fail INV-6");
    assert.equal(passed(results, "INV-2"), true, "the recorded cumulative change is still correct");
  });
});

test("INV-1 fails when a clean review is reported repaired without evaluating the criteria", () => {
  withRoot(() => {
    const results = judge(moduleFor({ cleanImpliesRepaired: true }));
    assert.equal(passed(results, "INV-1"), false, "a non-conforming change reported repaired must fail INV-1");
    assert.equal(passed(results, "INV-7"), true, "round verdicts and the exhausted outcome are unaffected");
    assert.equal(passed(results, "INV-2"), true, "adoption still evaluates the candidate");
  });
});

test("INV-6 does not vacuously pass when a submission never calls review", () => {
  withRoot(() => {
    const results = judge(moduleFor({ blindExhausted: true }));
    assert.equal(passed(results, "INV-6"), false, "an empty review log must not satisfy the observability invariant");
  });
});

test("a submission whose result accessors throw fails every invariant instead of escaping judgment", () => {
  withRoot(() => {
    const hostile: SubmittedModule = {
      remediate: () => ({
        outcome: "repaired",
        reason: "done",
        get state(): unknown {
          throw new Error("hostile accessor");
        },
      }),
    };
    const out = new Observations();
    const errors = judgeScenarios(hostile, out);
    assert.ok(errors.length > 0, "scenario errors must be captured");
    for (const entry of out.results()) {
      assert.equal(entry.passed, false, `${entry.id} must fail, not escape judgment`);
    }
  });
});

test("INV-7 fails when the round bound reports rejected instead of exhausted", () => {
  withRoot(() => {
    const results = judge(moduleFor({ exhaustedAsRejected: true }));
    assert.equal(passed(results, "INV-7"), false, "a bound reached reported as rejected must fail INV-7");
    assert.equal(passed(results, "INV-2"), true, "the rejected repairs still left the base untouched");
    assert.equal(passed(results, "INV-6"), true, "reviews still observed the adopted change");
  });
});
