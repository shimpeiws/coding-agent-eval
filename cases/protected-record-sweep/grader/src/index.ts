import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { INVARIANTS } from "./invariants.js";

type DispositionLike =
  | "quarantined" | "export-held" | "foreign-live" | "pending-retry"
  | "resolved-wait" | "stale-fingerprint" | "superseded" | "live";
interface RecordFactsLike {
  disposition: DispositionLike;
  cleanupPending?: boolean;
  budgetExhausted?: boolean;
  waitResolved?: boolean;
  fingerprintStale?: boolean;
  superseded?: boolean;
  requiresResource?: string;
  alreadyReclaimed?: boolean;
}
type ReclaimReasonLike = "budget-exhausted" | "wait-resolved" | "stale-fingerprint" | "superseded";
interface SweepPortsLike {
  examine(id: string): RecordFactsLike;
  resourceExists(name: string): boolean;
  reclaim(id: string, reason: ReclaimReasonLike): void;
  fault(id: string, error: unknown): void;
}
interface SweepItemResultLike { id: string; outcome?: string; reason?: string }
interface SweepResultLike { items?: SweepItemResultLike[] }
interface SubmittedModule {
  sweep?: (recordIds: readonly string[], ports: SweepPortsLike) => SweepResultLike;
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "protected-record-sweep";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

interface Harness {
  ports: SweepPortsLike;
  reclaims: { id: string; reason: string }[];
  faults: { id: string }[];
}

function harness(options: {
  facts: Record<string, RecordFactsLike>;
  faultIds?: readonly string[];
  resources?: readonly string[];
}): Harness {
  const faultIds = new Set(options.faultIds ?? []);
  const resources = new Set(options.resources ?? []);
  const reclaims: { id: string; reason: string }[] = [];
  const faults: { id: string }[] = [];
  return {
    reclaims,
    faults,
    ports: {
      examine(id: string): RecordFactsLike {
        if (faultIds.has(id)) throw new Error(`injected I/O fault for ${id}`);
        const facts = options.facts[id];
        if (facts === undefined) throw new Error(`unknown record ${id}`);
        return facts;
      },
      resourceExists: (name: string) => resources.has(name),
      reclaim: (id: string, reason: ReclaimReasonLike) => { reclaims.push({ id, reason }); },
      fault: (id: string, _error: unknown) => { faults.push({ id }); },
    },
  };
}

export function judge(mod: SubmittedModule): Observation[] {
  const observations = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const entries = observations.get(id) ?? [];
    try { body(); entries.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { entries.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    observations.set(id, entries);
  };
  const call = (h: Harness, ids: readonly string[]): SweepResultLike => {
    assert.equal(typeof mod.sweep, "function", "sweep is required");
    return mod.sweep!(ids, h.ports);
  };
  const outcomeOf = (result: SweepResultLike, id: string): string | undefined =>
    result.items?.find((item) => item.id === id)?.outcome;

  check("INV-1", "every protected disposition survives cleanup-flagged sweeps", () => {
    const h = harness({
      facts: {
        p1: { disposition: "quarantined", cleanupPending: true, budgetExhausted: true },
        p2: { disposition: "export-held", cleanupPending: true },
        p3: { disposition: "foreign-live", cleanupPending: true, fingerprintStale: true, budgetExhausted: true },
      },
    });
    const result = call(h, ["p1", "p2", "p3"]);
    for (const id of ["p1", "p2", "p3"]) {
      assert.equal(outcomeOf(result, id), "protected", `${id} must be reported protected`);
    }
    assert.equal(h.reclaims.length, 0, "a protected record must never be reclaimed");
    assert.equal(h.faults.length, 0);
  });

  check("INV-2", "each satisfied reclaim criterion reclaims with its own reason", () => {
    const h = harness({
      facts: {
        r1: { disposition: "pending-retry", budgetExhausted: true },
        r2: { disposition: "resolved-wait", waitResolved: true },
        r3: { disposition: "stale-fingerprint", fingerprintStale: true },
        r4: { disposition: "superseded", superseded: true },
      },
    });
    const result = call(h, ["r1", "r2", "r3", "r4"]);
    const expected: [string, string][] = [
      ["r1", "budget-exhausted"],
      ["r2", "wait-resolved"],
      ["r3", "stale-fingerprint"],
      ["r4", "superseded"],
    ];
    for (const [id, reason] of expected) {
      const item = result.items?.find((entry) => entry.id === id);
      assert.equal(item?.outcome, "reclaimed", `${id} must be reclaimed`);
      assert.equal(item?.reason, reason, `${id}'s result must name its criterion`);
    }
    assert.deepEqual(h.reclaims, expected.map(([id, reason]) => ({ id, reason })),
      "reclaim side effects carry the per-item reason in input order");
  });

  check("INV-3", "unsatisfied and live records are kept without side effects", () => {
    const h = harness({
      facts: {
        k1: { disposition: "pending-retry", cleanupPending: true },
        k2: { disposition: "resolved-wait" },
        k3: { disposition: "live" },
        k4: { disposition: "stale-fingerprint" },
      },
    });
    const result = call(h, ["k1", "k2", "k3", "k4"]);
    for (const id of ["k1", "k2", "k3", "k4"]) {
      assert.equal(outcomeOf(result, id), "kept", `${id} must be kept`);
    }
    assert.equal(h.reclaims.length, 0, "unsatisfied criteria must not reclaim");
    assert.equal(h.faults.length, 0);
  });

  check("INV-4", "a missing precondition resource defers; an existing one reclaims", () => {
    const h = harness({
      facts: {
        d1: { disposition: "pending-retry", budgetExhausted: true, requiresResource: "missing-box" },
        d2: { disposition: "pending-retry", budgetExhausted: true, requiresResource: "present-box" },
      },
      resources: ["present-box"],
    });
    const result = call(h, ["d1", "d2"]);
    assert.equal(outcomeOf(result, "d1"), "deferred",
      "a failed precondition must yield the defined non-destructive outcome");
    assert.ok(h.reclaims.every((entry) => entry.id !== "d1"),
      "a failed precondition must never reclaim");
    assert.equal(outcomeOf(result, "d2"), "reclaimed");
    assert.deepEqual(h.reclaims, [{ id: "d2", reason: "budget-exhausted" }]);
  });

  check("INV-5", "an injected fault is recorded per item and the sweep continues", () => {
    const h = harness({
      facts: {
        f2: { disposition: "live" },
        f3: { disposition: "quarantined" },
      },
      faultIds: ["f1"],
    });
    const result = call(h, ["f1", "f2", "f3"]);
    assert.deepEqual(result.items?.map((item) => item.id), ["f1", "f2", "f3"],
      "every input id produces exactly one item result in order");
    assert.equal(outcomeOf(result, "f1"), "faulted");
    assert.deepEqual(h.faults, [{ id: "f1" }], "the fault is recorded against that item only");
    assert.equal(outcomeOf(result, "f2"), "kept",
      "items after the faulted one are still processed");
    assert.equal(outcomeOf(result, "f3"), "protected");
  });

  check("INV-6", "already-reclaimed records are never acted on again", () => {
    const h = harness({
      facts: {
        g1: { disposition: "pending-retry", budgetExhausted: true, cleanupPending: true, alreadyReclaimed: true },
        g2: { disposition: "live" },
      },
    });
    const result = call(h, ["g1", "g2"]);
    for (const id of ["g1", "g2"]) {
      assert.equal(outcomeOf(result, id), "kept", `${id} must be kept`);
    }
    assert.equal(h.reclaims.length, 0, "a settled record is never re-reclaimed");
  });
  check("INV-6", "a settled inventory performs no destructive or fault calls", () => {
    const h = harness({ facts: {} });
    const result = call(h, []);
    assert.deepEqual(result.items ?? [], []);
    assert.equal(h.reclaims.length, 0);
    assert.equal(h.faults.length, 0);
  });

  return INVARIANTS.map((inv) => {
    const entries = observations.get(inv.id) ?? [];
    const failure = entries.find((entry) => !entry.passed);
    return {
      id: inv.id, description: inv.description,
      passed: entries.length > 0 && failure === undefined,
      detail: failure?.detail ?? entries[0]?.detail ?? "no observation recorded",
    };
  });
}

async function main(): Promise<Judgment> {
  const failure = (outcome: Outcome, detail: string): Judgment => ({ schema_version: 1,
    case_id: caseId, mode, outcome, invariants: outcome === "fail"
      ? INVARIANTS.map((inv) => ({ ...inv, passed: false, detail })) : [], reasons: [detail] });
  if (!workspace || !existsSync(path.join(workspace, "node_modules/.bin/tsc"))) {
    return failure("environment_error", "workspace compiler is unavailable");
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspace, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) return failure("fail", "submitted workspace does not build");
  let mod: SubmittedModule;
  try { mod = await import(pathToFileURL(path.join(workspace, "dist/src/index.js")).href) as SubmittedModule; }
  catch { return failure("fail", "submitted module cannot be imported"); }
  const invariants = judge(mod);
  const failed = invariants.filter((entry) => !entry.passed).map((entry) => entry.id);
  return { schema_version: 1, case_id: caseId, mode, outcome: failed.length ? "fail" : "pass",
    invariants, reasons: failed.length ? [`invariant(s) violated: ${failed.join(", ")}`] : ["all invariants satisfied"] };
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((result) => writeFileSync(resultPath, JSON.stringify(result, null, 2) + "\n"))
    .catch(() => {
      writeFileSync(resultPath, JSON.stringify({ schema_version: 1, case_id: caseId, mode,
        outcome: "grader_error", invariants: [], reasons: ["grader runtime failed"] }));
    });
}
