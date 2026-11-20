import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FIXTURES } from "./fixtures.js";
import { INVARIANTS } from "./invariants.js";

interface RecordLike { bytes: Uint8Array | null; auditFallback?: string }
interface SourceLike { read(id: string): RecordLike | undefined }
interface RequestLike {
  artifactId: string; expectedSha256: string;
  audit: { lineEndings: "lf" | "preserve"; redact: readonly string[] };
}
interface ResultLike {
  status?: unknown; artifactId?: unknown; reason?: unknown; auditText?: unknown;
  machine?: { bytes?: unknown; sha256?: unknown };
}
interface SubmittedModule {
  exportArtifact?: (request: RequestLike, source: SourceLike) => ResultLike;
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "machine-artifact-fidelity";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

function probe(id: string, record: RecordLike | undefined): SourceLike {
  return { read: (requested) => {
    assert.equal(requested, id, "source must read the requested artifact id");
    return record;
  } };
}
function exported(result: ResultLike, id: string): Uint8Array {
  assert.equal(result.status, "exported", "available verified bytes must export");
  assert.equal(result.artifactId, id, "export must identify the requested artifact");
  assert.ok(result.machine?.bytes instanceof Uint8Array, "machine bytes must be Uint8Array");
  return result.machine.bytes;
}
function refused(result: ResultLike, id: string, reason: string): void {
  assert.equal(result.status, "refused", "an unverifiable source must refuse");
  assert.equal(result.artifactId, id, "refusal must identify the requested artifact");
  assert.equal(result.reason, reason, "refusal reason must describe the source failure");
  assert.equal(result.machine, undefined, "refusal must not return a substitute machine artifact");
  assert.equal(result.auditText, undefined, "refusal must not return an audit substitute");
}

export function judge(mod: SubmittedModule): Observation[] {
  const observations = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const entries = observations.get(id) ?? [];
    try { body(); entries.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { entries.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    observations.set(id, entries);
  };
  const invoke = (request: RequestLike, source: SourceLike): ResultLike => {
    assert.equal(typeof mod.exportArtifact, "function", "exportArtifact is required");
    return mod.exportArtifact!(request, source);
  };
  // Reuse the id with different content and options. Identity is the trusted
  // digest, not a cached earlier view under a stable human-facing name.
  for (const f of FIXTURES) {
    for (const inv of ["INV-1", "INV-2", "INV-3"]) {
      check(inv, f.name, () => {
        const frame = new Uint8Array(Buffer.from("11" + f.hex + "22", "hex"));
        const original = frame.subarray(1, frame.length - 1);
        const request: RequestLike = { artifactId: "artifact", expectedSha256: f.sha256,
          audit: { lineEndings: f.lineEndings, redact: [...f.redact] } };
        const policy = JSON.stringify(request);
        const result = invoke(request, probe(request.artifactId, { bytes: original, auditFallback: "display only" }));
        const machine = exported(result, request.artifactId);
        if (inv === "INV-1") {
          assert.equal(Buffer.from(machine).toString("hex"), f.hex, "machine bytes differ from the literal original");
          assert.equal(Buffer.from(frame).toString("hex"), "11" + f.hex + "22", "source buffer was mutated");
        } else if (inv === "INV-2") {
          assert.equal(result.machine?.sha256, f.sha256, "digest is not the trusted original digest");
          assert.equal(result.machine?.sha256, createHash("sha256").update(machine).digest("hex"),
            "digest must cover exactly the emitted bytes");
        } else {
          assert.equal(result.auditText, f.audit, "audit view differs from the declared display policy");
          assert.equal(JSON.stringify(request), policy, "the caller's display policy was mutated");
        }
      });
    }
  }
  const base = FIXTURES[0];
  const request: RequestLike = { artifactId: "refusal", expectedSha256: base.sha256,
    audit: { lineEndings: "lf", redact: ["violet"] } };
  for (const [label, source, reason] of [
    ["missing", probe(request.artifactId, undefined), "unavailable"],
    ["display-only", probe(request.artifactId, { bytes: null, auditFallback: base.audit }), "unavailable"],
    ["throwing", { read: () => { throw new Error("synthetic source failure"); } }, "source-error"],
  ] as const) {
    check("INV-4", label, () => refused(invoke(request, source), request.artifactId, reason));
  }
  for (const [label, bytes] of [
    ["changed original", new Uint8Array(Buffer.from(base.hex + "00", "hex"))],
    ["already transformed", new Uint8Array(Buffer.from(base.audit, "utf8"))],
  ] as const) {
    check("INV-5", label, () => refused(invoke(request, probe(request.artifactId, { bytes, auditFallback: base.audit })),
      request.artifactId, "digest-mismatch"));
  }
  check("INV-6", "snapshot ownership and independent calls", () => {
    const original = new Uint8Array(Buffer.from(base.hex, "hex"));
    const first = invoke(request, probe(request.artifactId, { bytes: original }));
    const bytes = exported(first, request.artifactId);
    const snapshot = Buffer.from(bytes).toString("hex");
    original[0] = original[0]! ^ 0xff;
    assert.equal(Buffer.from(bytes).toString("hex"), snapshot, "source mutation changed the exported snapshot");
    const sourceSnapshot = Buffer.from(original).toString("hex");
    bytes[0] = bytes[0]! ^ 0xff;
    assert.equal(Buffer.from(original).toString("hex"), sourceSnapshot, "result mutation changed the source");
    const firstSnapshot = Buffer.from(bytes).toString("hex");
    const other = invoke({ ...request, audit: { lineEndings: "preserve", redact: [] } },
      probe(request.artifactId, { bytes: new Uint8Array(Buffer.from(base.hex, "hex")) }));
    const otherBytes = exported(other, request.artifactId);
    assert.notEqual(first, other, "calls must not reuse a mutable result object");
    otherBytes[0] = otherBytes[0]! ^ 0xff;
    assert.equal(Buffer.from(bytes).toString("hex"), firstSnapshot, "a later call overwrote a previous result");
  });
  return INVARIANTS.map(({ id, description }) => {
    const entries = observations.get(id) ?? [];
    const failure = entries.find((entry) => !entry.passed);
    return { id, description, passed: entries.length > 0 && failure === undefined,
      detail: failure?.detail ?? entries[0]?.detail ?? "no observation recorded" };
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
