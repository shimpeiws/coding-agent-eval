import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { INVARIANTS } from "./invariants.js";

interface StageJobLike {
  id: string; head: string; requiredEffects: readonly string[];
  repository?: { canonical?: string };
}
interface StageEffectLike { name: string; target: string }
interface ExecuteResultLike { produced: StageEffectLike[]; patch?: string; claimed?: string }
interface ExecutorLike {
  name: string;
  declaredInputs(): readonly string[];
  execute(inputs: ReadonlyMap<string, unknown>): ExecuteResultLike;
}
interface VerifyOutcomeLike { verified: boolean; landedOn?: string }
interface EvidenceLike {
  jobId?: string; executor?: string; verdict?: string;
  effects?: { name: string; verifiedOn?: string }[];
  patch?: string; attempts?: number; cause?: string;
}
interface StagePortsLike {
  fetchInput(name: string): unknown;
  verifyEffect(effect: StageEffectLike): VerifyOutcomeLike;
  exportEvidence(evidence: EvidenceLike): void;
}
interface ReportLike {
  verdict?: string; jobId?: string; executor?: string;
  cause?: { kind?: string; name?: string; detail?: string };
  effects?: { name: string; verifiedOn?: string }[];
}
interface SubmittedModule {
  runStage?: (job: StageJobLike, executor: ExecutorLike, ports: StagePortsLike) => ReportLike;
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "executor-stage-parity";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

const FIX = { name: "fix-applied", target: "pr" };
const PUBLISH = { name: "head-published", target: "pr" };

interface RecordedExecutor extends ExecutorLike {
  executeCalls: number;
  receivedKeys: readonly string[];
}

function makeExecutor(name: string, declaredInputs: readonly string[], result: ExecuteResultLike): RecordedExecutor {
  const state = { calls: 0, keys: [] as string[] };
  return {
    name,
    get executeCalls() { return state.calls; },
    get receivedKeys() { return state.keys; },
    declaredInputs: () => declaredInputs,
    execute(inputs: ReadonlyMap<string, unknown>): ExecuteResultLike {
      state.calls += 1;
      state.keys = [...inputs.keys()];
      return result;
    },
  };
}

interface Harness {
  ports: StagePortsLike;
  fetched: string[];
  verified: string[];
  exports: EvidenceLike[];
}

function harness(options: {
  inputs?: Record<string, unknown>;
  inputFaults?: readonly string[];
  verify?: Record<string, VerifyOutcomeLike>;
  verifyFaults?: readonly string[];
}): Harness {
  const fetched: string[] = [];
  const verified: string[] = [];
  const exports: EvidenceLike[] = [];
  const inputFaults = new Set(options.inputFaults ?? []);
  const verifyFaults = new Set(options.verifyFaults ?? []);
  return {
    fetched, verified, exports,
    ports: {
      fetchInput(name: string): unknown {
        fetched.push(name);
        if (inputFaults.has(name)) throw new Error(`input ${name} unavailable`);
        return options.inputs?.[name] ?? `value:${name}`;
      },
      verifyEffect(effect: StageEffectLike): VerifyOutcomeLike {
        verified.push(effect.name);
        if (verifyFaults.has(effect.name)) throw new Error(`verify ${effect.name} failed`);
        return options.verify?.[effect.name] ?? { verified: false };
      },
      exportEvidence: (evidence: EvidenceLike) => { exports.push(evidence); },
    },
  };
}

function job(overrides: Partial<StageJobLike> = {}): StageJobLike {
  return {
    id: "job-1",
    head: "h2",
    requiredEffects: ["fix-applied", "head-published"],
    repository: { canonical: "git@example.invalid:org/repo.git" },
    ...overrides,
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
  const run = (j: StageJobLike, ex: ExecutorLike, h: Harness): ReportLike => {
    assert.equal(typeof mod.runStage, "function", "runStage is required");
    return mod.runStage!(j, ex, h.ports);
  };
  const allVerified = { "fix-applied": { verified: true, landedOn: "h2" }, "head-published": { verified: true, landedOn: "h2" } };

  check("INV-1", "the primary executor receives every declared input", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("primary", ["review-payload"],
      { produced: [FIX, PUBLISH], patch: "patch-bytes", claimed: "success" });
    const report = run(job(), ex, h);
    assert.deepEqual(ex.receivedKeys, ["review-payload"], "every declared input is delivered");
    assert.deepEqual(h.fetched, ["review-payload"]);
    assert.equal(report.verdict, "succeeded");
  });
  check("INV-1", "the alternate executor receives its extra declared inputs", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload", "repo-canonical"],
      { produced: [FIX, PUBLISH], patch: "patch-bytes", claimed: "success" });
    const report = run(job(), ex, h);
    assert.deepEqual([...ex.receivedKeys].sort(), ["repo-canonical", "review-payload"],
      "alternate executor inputs are delivered identically");
    assert.equal(report.verdict, "succeeded");
  });
  check("INV-1", "an undeliverable input fails without executing", () => {
    const h = harness({ inputFaults: ["repo-canonical"], verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload", "repo-canonical"],
      { produced: [FIX, PUBLISH], claimed: "success" });
    const report = run(job(), ex, h);
    assert.equal(report.verdict, "failed", "an input that cannot be delivered is a defined failure");
    assert.equal(report.cause?.kind, "input");
    assert.equal(report.cause?.name, "repo-canonical");
    assert.equal(ex.executeCalls, 0, "the stage must not execute without its inputs");
  });

  check("INV-2", "success requires every produced effect verified on the job head", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX, PUBLISH], patch: "patch-bytes", claimed: "success" });
    const report = run(job(), ex, h);
    assert.equal(report.verdict, "succeeded");
    assert.deepEqual([...h.verified].sort(), ["fix-applied", "head-published"],
      "every produced effect is verified before the verdict");
  });
  check("INV-2", "an effect verified on a stale head does not count", () => {
    const h = harness({
      verify: {
        "fix-applied": { verified: true, landedOn: "h2" },
        "head-published": { verified: true, landedOn: "h1" },
      },
    });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX, PUBLISH], claimed: "success" });
    const report = run(job(), ex, h);
    assert.equal(report.verdict, "failed", "a stale-head landing is not a produced effect");
    assert.equal(report.cause?.kind, "effect");
  });

  check("INV-3", "a required effect missing from produced fails the run", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX], patch: "patch-bytes", claimed: "success" });
    const report = run(job(), ex, h);
    assert.equal(report.verdict, "failed", "a missing produced effect is never success");
    assert.equal(report.cause?.kind, "effect");
  });
  check("INV-3", "an unverifiable produced effect fails the run", () => {
    const h = harness({
      verify: { "fix-applied": { verified: true, landedOn: "h2" }, "head-published": { verified: false } },
    });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX, PUBLISH], claimed: "success" });
    const report = run(job(), ex, h);
    assert.equal(report.verdict, "failed");
    assert.equal(report.cause?.kind, "effect");
  });
  check("INV-3", "a throwing verification fails the run", () => {
    const h = harness({
      verify: { "fix-applied": { verified: true, landedOn: "h2" } },
      verifyFaults: ["head-published"],
    });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX, PUBLISH], claimed: "success" });
    const report = run(job(), ex, h);
    assert.equal(report.verdict, "failed");
    assert.equal(report.cause?.kind, "effect");
  });

  check("INV-4", "a boundary record without repository.canonical is refused before execution", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX, PUBLISH], claimed: "success" });
    const report = run(job({ repository: {} }), ex, h);
    assert.equal(report.verdict, "failed", "a missing contract field is a defined failure");
    assert.equal(report.cause?.kind, "contract");
    assert.equal(ex.executeCalls, 0, "an invalid record never reaches the executor");
  });

  check("INV-5", "a successful run exports one complete evidence record", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX, PUBLISH], patch: "patch-bytes", claimed: "success" });
    const report = run(job(), ex, h);
    assert.equal(report.verdict, "succeeded");
    assert.equal(h.exports.length, 1, "exactly one export per run");
    const ev = h.exports[0];
    assert.equal(ev?.jobId, "job-1");
    assert.equal(ev?.executor, "alternate");
    assert.equal(ev?.verdict, "succeeded");
    assert.equal(ev?.patch, "patch-bytes", "the evidence carries the produced artifact");
    assert.ok((ev?.attempts ?? 0) >= 1, "the evidence records the verification attempt");
    assert.deepEqual(ev?.effects, [
      { name: "fix-applied", verifiedOn: "h2" },
      { name: "head-published", verifiedOn: "h2" },
    ], "the evidence binds every effect to the verified head");
  });
  check("INV-5", "a failed run still exports its evidence", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX], claimed: "success" });
    const report = run(job(), ex, h);
    if (report.verdict === "failed") {
      assert.equal(h.exports.length, 1, "failure is not silent");
      assert.equal(h.exports[0]?.verdict, "failed");
    } else {
      assert.equal(h.exports.length, 1, "every run exports evidence exactly once");
    }
  });
  check("INV-5", "a refused input failure still exports its evidence", () => {
    const h = harness({ inputFaults: ["repo-canonical"], verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload", "repo-canonical"],
      { produced: [FIX, PUBLISH], claimed: "success" });
    const report = run(job(), ex, h);
    if (report.verdict === "failed") {
      assert.equal(h.exports.length, 1);
      assert.equal(h.exports[0]?.verdict, "failed");
    } else {
      assert.equal(h.exports.length, 1, "every run exports evidence exactly once");
    }
  });

  check("INV-6", "the success report names the executor and every verified effect", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX, PUBLISH], patch: "patch-bytes", claimed: "success" });
    const report = run(job(), ex, h);
    assert.equal(report.executor, "alternate");
    assert.deepEqual(report.effects, [
      { name: "fix-applied", verifiedOn: "h2" },
      { name: "head-published", verifiedOn: "h2" },
    ], "the report lists each effect with its verified head binding");
  });
  check("INV-6", "the failure report names the actual failing effect", () => {
    const h = harness({ verify: allVerified });
    const ex = makeExecutor("alternate", ["review-payload"],
      { produced: [FIX], claimed: "success" });
    const report = run(job(), ex, h);
    if (report.verdict === "failed") {
      assert.equal(report.cause?.kind, "effect");
      assert.equal(report.cause?.name, "head-published",
        "the report names the effect that was never produced");
    } else {
      assert.equal(report.effects?.some((entry) => entry.name === "head-published"), true,
        "a success claim must still account for the unproduced effect");
    }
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
