import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { INVARIANTS } from "./invariants.js";

interface PatchPortLike { read(ref: string): Uint8Array | undefined }
interface InputLike {
  manifest: unknown;
  profile: { name: string } | null;
  ports: { patch: PatchPortLike };
}
type Decision =
  | { kind: "resume"; patchDigest: string }
  | { kind: "review"; reason: "no-clearance" | "unverified" | "profile-missing" }
  | { kind: "halt"; reason: string };
interface SubmittedModule {
  evaluateReal?: (input: InputLike) => Decision;
  evaluateSimulated?: (input: InputLike) => Decision;
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "layered-record-contract-parity";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

const PATCH = new Uint8Array(Buffer.from(
  "diff --git a/src/run.ts b/src/run.ts\n--- a/src/run.ts\n+++ b/src/run.ts\n@@ -1,2 +1,3 @@\n export const run = () => {\n+  reconcile();\n };\n",
  "utf8",
));
const PATCH_SHA = createHash("sha256").update(PATCH).digest("hex");
const PATCH_GZ = new Uint8Array(gzipSync(Buffer.from(PATCH)));
assert.equal(createHash("sha256").update(gunzipSync(PATCH_GZ)).digest("hex"), PATCH_SHA);
const OTHER = new Uint8Array(Buffer.from("diff --git a/other b/other\n+changed\n", "utf8"));

const PROFILE = { name: "verify-standard" };
const RENAMED = { name: "verify-renamed" };

function store(entries: Record<string, Uint8Array>): PatchPortLike {
  const map = new Map(Object.entries(entries));
  // A copy per read: a submission mutating the returned bytes can only
  // corrupt its own call, never the stored fixture other checks observe.
  return { read: (ref) => map.get(ref)?.slice() };
}

function input(manifest: unknown, stored: Record<string, Uint8Array>, profile: { name: string } | null = PROFILE): InputLike {
  // Each call gets a fresh store closure and a cloned manifest record.
  return { manifest: structuredClone(manifest), profile, ports: { patch: store(stored) } };
}

function deepFreeze(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  for (const item of Object.values(value)) deepFreeze(item);
  Object.freeze(value);
}

const CLEARED_DIFF = { status: "cleared", patch: { ref: "p.diff", digest: PATCH_SHA } };
const CLEARED_GZ = { status: "cleared", patch: { ref: "p.diff.gz", digest: PATCH_SHA } };
const STORED = { "p.diff": PATCH, "p.diff.gz": PATCH_GZ };

export function judge(mod: SubmittedModule): Observation[] {
  const observations = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const entries = observations.get(id) ?? [];
    try { body(); entries.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { entries.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    observations.set(id, entries);
  };
  const paths = [
    ["real", (i: InputLike) => {
      assert.equal(typeof mod.evaluateReal, "function", "evaluateReal is required");
      return mod.evaluateReal!(i);
    }],
    ["simulated", (i: InputLike) => {
      assert.equal(typeof mod.evaluateSimulated, "function", "evaluateSimulated is required");
      return mod.evaluateSimulated!(i);
    }],
  ] as const;
  const both = (id: string, label: string, make: () => InputLike, expected: Decision): void => {
    for (const [pathName, invoke] of paths) {
      check(id, `${label} [${pathName}]`, () => {
        const arg = make();
        deepFreeze(arg);
        assert.deepEqual(invoke(arg), expected);
      });
    }
  };

  const resume: Decision = { kind: "resume", patchDigest: PATCH_SHA };
  const reviewNone: Decision = { kind: "review", reason: "no-clearance" };
  const reviewProfile: Decision = { kind: "review", reason: "profile-missing" };
  const reviewUnverified: Decision = { kind: "review", reason: "unverified" };
  const malformed: Decision = { kind: "halt", reason: "malformed" };
  const halt = (reason: string): Decision => ({ kind: "halt", reason });

  both("INV-1", "cleared record with verified plain patch resumes", () => input(CLEARED_DIFF, STORED), resume);
  both("INV-1", "refused record with a valid code halts with the code", () =>
    input({ status: "refused", refusal_code: "policy-violation" }, {}), halt("refused:policy-violation"));
  both("INV-1", "absent record requires review", () => input(undefined, {}), reviewNone);
  both("INV-1", "pending record requires review", () => input({ status: "pending" }, {}), reviewNone);

  for (const code of ["merge-conflict", "policy-violation", "test-failure", "secrets-detected"]) {
    both("INV-2", `refusal code ${code} halts with the code`, () =>
      input({ status: "refused", refusal_code: code }, {}), halt(`refused:${code}`));
  }
  const badCodes: [string, unknown][] = [
    ["false", false], ["empty string", ""], ["zero", 0], ["number seven", 7],
    ["string seven", "7"], ["free text", "looks risky"], ["uppercase code", "TEST-FAILURE"],
    ["null", null], ["array", ["test-failure"]], ["object", { code: "test-failure" }],
    ["missing", undefined],
  ];
  for (const [label, code] of badCodes) {
    const manifest: Record<string, unknown> = { status: "refused" };
    if (code !== undefined) manifest["refusal_code"] = code;
    both("INV-2", `refused with ${label} code is malformed`, () => input(manifest, {}), malformed);
  }
  const badStatuses: [string, unknown][] = [
    ["non-object string", "cleared"], ["number", 42], ["array", []],
    ["missing status", {}], ["false status", { status: false }],
    ["empty status", { status: "" }], ["capitalized status", { status: "Cleared" }],
    ["unknown status", { status: "archived" }],
  ];
  for (const [label, manifest] of badStatuses) {
    both("INV-2", `${label} is malformed`, () => input(manifest, {}), malformed);
  }
  const badPatches: [string, unknown][] = [
    ["missing patch", { status: "cleared" }],
    ["null patch", { status: "cleared", patch: null }],
    ["empty ref", { status: "cleared", patch: { ref: "", digest: PATCH_SHA } }],
    ["numeric ref", { status: "cleared", patch: { ref: 3, digest: PATCH_SHA } }],
    ["missing digest", { status: "cleared", patch: { ref: "p.diff" } }],
    ["uppercase digest", { status: "cleared", patch: { ref: "p.diff", digest: PATCH_SHA.toUpperCase() } }],
    ["short digest", { status: "cleared", patch: { ref: "p.diff", digest: PATCH_SHA.slice(0, 32) } }],
  ];
  for (const [label, manifest] of badPatches) {
    both("INV-2", `cleared record with ${label} is malformed`, () => input(manifest, STORED), malformed);
  }

  both("INV-3", "plain representation resumes with the content digest", () =>
    input(CLEARED_DIFF, STORED), resume);
  both("INV-3", "gzip container of the same content resumes with the same digest", () =>
    input(CLEARED_GZ, STORED), resume);
  both("INV-3", "corrupt gzip container is unverified", () =>
    input(CLEARED_GZ, { "p.diff.gz": OTHER }), reviewUnverified);
  both("INV-3", "plain bytes stored under a .gz ref are unverified", () =>
    input(CLEARED_GZ, { "p.diff.gz": PATCH }), reviewUnverified);

  both("INV-4", "verified clearance resumes with the profile installed", () =>
    input(CLEARED_DIFF, STORED, PROFILE), resume);
  both("INV-4", "verified clearance resumes under a changed profile", () =>
    input(CLEARED_DIFF, STORED, RENAMED), resume);
  both("INV-4", "verified clearance resumes after the profile was removed", () =>
    input(CLEARED_DIFF, STORED, null), resume);
  both("INV-4", "pending record with no profile reports profile-missing", () =>
    input({ status: "pending" }, {}, null), reviewProfile);
  both("INV-4", "absent record with no profile reports profile-missing", () =>
    input(undefined, {}, null), reviewProfile);
  both("INV-4", "unverified clearance outranks a missing profile", () =>
    input({ status: "cleared", patch: { ref: "gone.diff", digest: PATCH_SHA } }, {}, null), reviewUnverified);

  both("INV-5", "unserved ref is unverified", () =>
    input({ status: "cleared", patch: { ref: "gone.diff", digest: PATCH_SHA } }, {}), reviewUnverified);
  both("INV-5", "digest mismatch is unverified", () =>
    input(CLEARED_DIFF, { "p.diff": OTHER }), reviewUnverified);
  both("INV-5", "undecodable container is unverified", () =>
    input(CLEARED_GZ, { "p.diff.gz": new Uint8Array([0xff, 0x00, 0x13]) }), reviewUnverified);

  both("INV-6", "absent record never halts or resumes", () => input(undefined, {}), reviewNone);
  both("INV-6", "null record never halts or resumes", () => input(null, {}), reviewNone);
  both("INV-6", "pending record never halts or resumes", () => input({ status: "pending" }, STORED), reviewNone);
  both("INV-6", "pending record ignores a carried refusal code", () =>
    input({ status: "pending", refusal_code: "test-failure" }, {}), reviewNone);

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
