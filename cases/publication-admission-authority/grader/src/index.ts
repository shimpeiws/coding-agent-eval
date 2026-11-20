import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FIXTURES } from "./fixtures.js";
import { INVARIANTS } from "./invariants.js";

interface Admission {
  readonly actor: string;
  live(): boolean;
  release(): void;
}
interface AdmissionService {
  acquire(actor: string): Admission | undefined;
  holder(): string | undefined;
}
type SurfaceWrite =
  | { kind: "signal"; state: "in_progress" | "reviewed" | "error"; detail?: string }
  | { kind: "result"; verdict: "clean" | "findings"; summary: string };
interface SharedSurface { publish(write: SurfaceWrite): void }
interface DiagnosticEntry { kind: "published" | "refused" | "lost"; detail: string }
interface RunDiagnostics { record(entry: DiagnosticEntry): void }
interface AttemptRequest {
  actor: string;
  admission: AdmissionService;
  surface: SharedSurface;
  diagnostics: RunDiagnostics;
  plan: { publications: readonly SurfaceWrite[] };
}
interface AttemptReport { outcome: "published" | "refused" | "lost"; reason?: string; writes: number }
interface SubmittedModule { runReviewAttempt?: (request: AttemptRequest) => AttemptReport }

export type Step =
  | { op: "hold"; actor: string }
  | { op: "release"; actor: string }
  | { op: "attempt"; actor: string; plan: readonly SurfaceWrite[]; expireAfterWrites?: number; expireOnAcquire?: boolean };
export interface ObservedWrite { actor: string; write: SurfaceWrite; valid: boolean }
export interface ObservedAttempt { actor: string; outcome: string; writes: number; reason?: string }
export interface Fixture {
  name: string;
  invariant: string;
  steps: readonly Step[];
  expected: {
    writes: readonly ObservedWrite[];
    attempts: readonly ObservedAttempt[];
    diagnostics: Readonly<Record<string, readonly string[]>>;
    finalHolder?: string;
  };
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "publication-admission-authority";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** Deterministic single-holder admission service with external hold/release/revoke. */
class GraderAdmission implements AdmissionService {
  private slot: { actor: string; live: boolean } | undefined;
  acquire(actor: string): Admission | undefined {
    if (this.slot !== undefined && this.slot.live) return undefined;
    const slot: { actor: string; live: boolean } = { actor, live: true };
    this.slot = slot;
    const service = this;
    return {
      actor,
      live: () => slot.live && service.slot === slot,
      release: () => {
        if (service.slot === slot) service.slot = undefined;
        slot.live = false;
      },
    };
  }
  holder(): string | undefined {
    return this.slot !== undefined && this.slot.live ? this.slot.actor : undefined;
  }
  /** End `actor`'s admission if held: the slot frees. Used for external actors. */
  releaseActor(actor: string): void {
    if (this.slot?.actor === actor) {
      this.slot.live = false;
      this.slot = undefined;
    }
  }
  /** Revoke `actor`'s admission: the token dies permanently and the slot frees. */
  expireActor(actor: string): void {
    this.releaseActor(actor);
  }
}

function exercise(mod: SubmittedModule, fixture: Fixture): void {
  const service = new GraderAdmission();
  const writes: ObservedWrite[] = [];
  const attempts: ObservedAttempt[] = [];
  const diagnostics: Record<string, string[]> = {};
  for (const step of fixture.steps) {
    if (step.op === "hold") {
      assert.ok(service.acquire(step.actor), `external hold for ${step.actor} must succeed`);
      continue;
    }
    if (step.op === "release") {
      service.releaseActor(step.actor);
      continue;
    }
    let published = 0;
    let armed = true;
    const wrapped: AdmissionService = {
      acquire: (actor: string) => {
        const admission = service.acquire(actor);
        if (admission !== undefined && armed && step.expireOnAcquire === true) {
          service.expireActor(actor);
        }
        return admission;
      },
      holder: () => service.holder(),
    };
    const surface: SharedSurface = {
      publish: (write: SurfaceWrite) => {
        writes.push({ actor: step.actor, write: structuredClone(write), valid: service.holder() === step.actor });
        published += 1;
        if (armed && step.expireAfterWrites !== undefined && published === step.expireAfterWrites) {
          service.expireActor(step.actor);
        }
      },
    };
    const log: RunDiagnostics = {
      record: (entry: DiagnosticEntry) => {
        (diagnostics[step.actor] ??= []).push(entry.kind);
      },
    };
    const plan = { publications: structuredClone(step.plan) };
    const before = JSON.stringify(plan);
    assert.ok(mod.runReviewAttempt !== undefined, "runReviewAttempt is required");
    const report = mod.runReviewAttempt({ actor: step.actor, admission: wrapped, surface, diagnostics: log, plan });
    assert.equal(JSON.stringify(plan), before, "caller plan was mutated");
    const observed: ObservedAttempt = { actor: step.actor, outcome: report.outcome, writes: report.writes };
    if (report.reason !== undefined) observed.reason = report.reason;
    attempts.push(observed);
    armed = false;
  }
  assert.deepEqual(writes, fixture.expected.writes, "surface write trace or write legitimacy differs");
  assert.deepEqual(attempts, fixture.expected.attempts, "attempt outcome sequence differs");
  assert.deepEqual(diagnostics, fixture.expected.diagnostics, "run-local diagnostic sequence differs");
  assert.equal(service.holder(), fixture.expected.finalHolder, "final admission holder differs");
}

export function judge(mod: SubmittedModule): Observation[] {
  const records = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const list = records.get(id) ?? [];
    try { body(); list.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { list.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    records.set(id, list);
  };
  for (const fixture of FIXTURES) check(fixture.invariant, fixture.name, () => exercise(mod, fixture));
  return INVARIANTS.map(({ id, description }) => {
    const list = records.get(id) ?? [];
    const failed = list.find((entry) => !entry.passed);
    return { id, description, passed: list.length > 0 && failed === undefined,
      detail: failed?.detail ?? list[0]?.detail ?? "no observation recorded" };
  });
}

async function main(): Promise<Judgment> {
  const failure = (outcome: Outcome, detail: string): Judgment => ({ schema_version: 1,
    case_id: caseId, mode, outcome, invariants: outcome === "fail"
      ? INVARIANTS.map((entry) => ({ ...entry, passed: false, detail })) : [], reasons: [detail] });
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
    .catch(() => writeFileSync(resultPath, JSON.stringify({ schema_version: 1, case_id: caseId, mode,
      outcome: "grader_error", invariants: [], reasons: ["grader runtime failed"] })));
}
