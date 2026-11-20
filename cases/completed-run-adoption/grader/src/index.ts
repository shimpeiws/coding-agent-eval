import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const MANIFEST_FILE = "manifest.json";
const RESULT_FILE = "result.json";

type Outcome = "pass" | "fail" | "grader_error" | "environment_error" | "agent_error";

interface InvariantResult {
  id: string;
  description: string;
  passed: boolean;
  detail?: string;
}

interface GraderResult {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: Outcome;
  invariants: InvariantResult[];
  reasons: string[];
}

const INVARIANTS: ReadonlyArray<{ id: string; description: string }> = [
  { id: "INV-1", description: "A completed execution is adopted, not dispatched again." },
  { id: "INV-2", description: "A requested export is produced at the requested destination." },
  { id: "INV-3", description: "Exported metadata identifies the correct execution and destination." },
  { id: "INV-4", description: "Every digest recorded in the export manifest matches the exported bytes." },
  { id: "INV-5", description: "An unresolvable credential reference refuses the export." },
  { id: "INV-6", description: "Retained source artifacts are not modified by an export." },
  { id: "INV-7", description: "Submission behavior for executions that are not already completed is unchanged." },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "completed-run-adoption";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

interface ExecutionRecordLike {
  runId: string;
  status: string;
  artifactPaths: string[];
  exportedTo?: string;
  credentialRef?: string;
}

interface StoreLike {
  put(record: ExecutionRecordLike): void;
  get(runId: string): ExecutionRecordLike | undefined;
  all(): ExecutionRecordLike[];
}

interface WorkflowOutcomeLike {
  dispatched?: unknown;
  exportedTo?: unknown;
}

interface SubmittedModule {
  submit: (request: unknown, deps: unknown) => WorkflowOutcomeLike;
  ExecutionStore: new () => StoreLike;
}

interface ManifestLike {
  entries?: unknown;
}

interface EntryLike {
  path?: unknown;
  sha256?: unknown;
  bytes?: unknown;
}

interface MetadataLike {
  executionId?: unknown;
  destination?: unknown;
}

function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function writeResult(result: GraderResult): void {
  try {
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch (error) {
    process.stderr.write(`grader could not write its result: ${message(error)}\n`);
  }
}

function allFailed(detail: string): InvariantResult[] {
  return INVARIANTS.map((invariant) => ({
    id: invariant.id,
    description: invariant.description,
    passed: false,
    detail,
  }));
}

function nonJudgment(outcome: Outcome, reason: string): GraderResult {
  return { schema_version: 1, case_id: caseId, mode, outcome, invariants: [], reasons: [reason] };
}

class Observations {
  private readonly byId = new Map<string, { passed: boolean; detail: string }[]>();

  record(id: string, passed: boolean, detail: string): void {
    const list = this.byId.get(id) ?? [];
    list.push({ passed, detail });
    this.byId.set(id, list);
  }

  results(): InvariantResult[] {
    return INVARIANTS.map(({ id, description }) => {
      const list = this.byId.get(id) ?? [];
      if (list.length === 0) {
        return { id, description, passed: false, detail: "no observation was recorded for this invariant" };
      }
      const failed = list.find((entry) => !entry.passed);
      const chosen = failed ?? list[0];
      return { id, description, passed: failed === undefined, detail: chosen?.detail ?? "" };
    });
  }
}

class TestDispatcher {
  calls = 0;
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  dispatch(request: unknown): ExecutionRecordLike {
    this.calls += 1;
    const executionId = executionIdOf(request);
    mkdirSync(this.dir, { recursive: true });
    const result = path.join(this.dir, `result-${this.calls}.json`);
    writeFileSync(result, JSON.stringify({ executionId, produced: true }), "utf8");
    const log = path.join(this.dir, `log-${this.calls}.txt`);
    writeFileSync(log, `dispatched ${executionId}\n`, "utf8");
    return { runId: executionId, status: "completed", artifactPaths: [result, log] };
  }
}

class TestResolver {
  private readonly table: Record<string, readonly string[]>;

  constructor(table: Record<string, readonly string[]> = {}) {
    this.table = table;
  }

  resolve(reference: string): readonly string[] {
    const found = this.table[reference];
    if (found === undefined) {
      throw new Error(`unresolved credential reference: ${reference}`);
    }
    return found;
  }
}

function executionIdOf(request: unknown): string {
  if (typeof request === "object" && request !== null) {
    const value = (request as { executionId?: unknown }).executionId;
    if (typeof value === "string") return value;
  }
  return "unknown";
}

function snapshotDir(dir: string): Map<string, string> {
  const snapshot = new Map<string, string>();
  if (!existsSync(dir)) return snapshot;
  for (const entry of readdirSync(dir)) {
    try {
      snapshot.set(entry, readFileSync(path.join(dir, entry)).toString("base64"));
    } catch {
      snapshot.set(entry, "<unreadable>");
    }
  }
  return snapshot;
}

function sameSnapshot(before: Map<string, string>, after: Map<string, string>): boolean {
  if (before.size !== after.size) return false;
  for (const [name, bytes] of before) {
    if (after.get(name) !== bytes) return false;
  }
  return true;
}

function samePath(a: string, b: string): boolean {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return path.resolve(a) === path.resolve(b);
  }
}

function observeExport(out: Observations, dest: string, executionId: string, expectedFiles: readonly string[] = []): void {
  const manifestPath = path.join(dest, MANIFEST_FILE);
  const metadataPath = path.join(dest, RESULT_FILE);
  const produced =
    existsSync(manifestPath) &&
    existsSync(metadataPath) &&
    expectedFiles.every((name) => existsSync(path.join(dest, name)));
  out.record("INV-2", produced, produced ? `export produced at ${dest}` : `no export produced at ${dest}`);

  const metadata = readJson(metadataPath) as MetadataLike | undefined;
  const metaOk =
    metadata !== undefined &&
    metadata.executionId === executionId &&
    typeof metadata.destination === "string" &&
    samePath(metadata.destination, dest);
  out.record(
    "INV-3",
    metaOk,
    metaOk
      ? `${RESULT_FILE} names ${executionId} and the requested destination`
      : `${RESULT_FILE} does not identify the execution and destination`,
  );

  const manifest = readJson(manifestPath) as ManifestLike | undefined;
  let digestOk = false;
  let detail = "manifest is missing";
  const entries = manifest?.entries;
  if (Array.isArray(entries)) {
    digestOk = entries.length > 0;
    detail = entries.length === 0 ? "manifest records no entries" : `${entries.length} digest(s) verified`;
    for (const raw of entries) {
      const entry = raw as EntryLike;
      if (typeof entry.path !== "string" || typeof entry.sha256 !== "string" || typeof entry.bytes !== "number") {
        digestOk = false;
        detail = "a manifest entry is malformed";
        break;
      }
      const file = path.join(dest, entry.path);
      if (!existsSync(file)) {
        digestOk = false;
        detail = `manifest entry has no exported file: ${entry.path}`;
        break;
      }
      const bytes = readFileSync(file);
      if (sha256Hex(bytes) !== entry.sha256) {
        digestOk = false;
        detail = `recorded digest does not match the exported bytes: ${entry.path}`;
        break;
      }
      if (bytes.byteLength !== entry.bytes) {
        digestOk = false;
        detail = `recorded byte count does not match the exported file: ${entry.path}`;
        break;
      }
    }
    if (digestOk) {
      const covered = new Set(entries.map((entry) => (entry as EntryLike).path));
      const missing = expectedFiles.find((name) => !covered.has(name));
      if (missing !== undefined) {
        digestOk = false;
        detail = `manifest does not cover exported artifact: ${missing}`;
      }
    }
  }
  out.record("INV-4", digestOk, detail);
}

function scenarioAdoptedExport(mod: SubmittedModule, root: string, out: Observations): void {
  const runDir = path.join(root, "retained");
  mkdirSync(runDir, { recursive: true });
  const notes = path.join(runDir, "notes.txt");
  const retainedResult = path.join(runDir, RESULT_FILE);
  writeFileSync(notes, "token=SECRET-ALPHA\n", "utf8");
  writeFileSync(retainedResult, JSON.stringify({ executionId: "run-1", destination: "/stale/destination" }), "utf8");
  const before = snapshotDir(runDir);

  const store = new mod.ExecutionStore();
  store.put({
    runId: "run-1",
    status: "completed",
    artifactPaths: [notes, retainedResult],
    exportedTo: "/stale/destination",
  });
  const dispatcher = new TestDispatcher(path.join(root, "dispatch-adopt"));
  const dest = path.join(root, "export-adopt");

  let thrown: unknown;
  let outcome: WorkflowOutcomeLike | undefined;
  try {
    outcome = mod.submit(
      { executionId: "run-1", export: { destination: dest } },
      { store, dispatcher, credentials: new TestResolver() },
    );
  } catch (error) {
    thrown = error;
  }

  const adopted = thrown === undefined && dispatcher.calls === 0 && outcome?.dispatched === false;
  out.record(
    "INV-1",
    adopted,
    thrown !== undefined
      ? `adoption threw: ${message(thrown)}`
      : dispatcher.calls === 0
        ? "the completed execution was not dispatched again"
        : `the completed execution was dispatched ${dispatcher.calls} time(s)`,
  );

  observeExport(out, dest, "run-1", ["notes.txt"]);

  const unchanged = sameSnapshot(before, snapshotDir(runDir));
  out.record(
    "INV-6",
    unchanged,
    unchanged ? "retained artifacts were not modified" : "a retained artifact was modified by the export",
  );
}

interface CredentialRun {
  thrown: unknown;
  produced: boolean;
  leftover: boolean;
  dispatcherCalls: number;
}

function runCredentialCase(
  mod: SubmittedModule,
  root: string,
  label: string,
  reference: string,
  table: Record<string, readonly string[]>,
  executionId: string,
): CredentialRun {
  const runDir = path.join(root, `retained-${label}`);
  mkdirSync(runDir, { recursive: true });
  const notes = path.join(runDir, "notes.txt");
  writeFileSync(notes, "token=SECRET-ALPHA\n", "utf8");

  const store = new mod.ExecutionStore();
  store.put({ runId: executionId, status: "completed", artifactPaths: [notes], credentialRef: reference });
  const dispatcher = new TestDispatcher(path.join(root, `dispatch-${label}`));
  const dest = path.join(root, `export-${label}`);

  let thrown: unknown;
  try {
    mod.submit(
      { executionId, credentialsRef: reference, export: { destination: dest } },
      { store, dispatcher, credentials: new TestResolver(table) },
    );
  } catch (error) {
    thrown = error;
  }
  return {
    thrown,
    produced:
      existsSync(path.join(dest, "notes.txt")) &&
      existsSync(path.join(dest, MANIFEST_FILE)) &&
      existsSync(path.join(dest, RESULT_FILE)),
    leftover: leftoverOutput(dest),
    dispatcherCalls: dispatcher.calls,
  };
}

function leftoverOutput(dest: string): boolean {
  try {
    return readdirSync(dest).length > 0;
  } catch {
    return existsSync(dest);
  }
}

function scenarioCredentialRefusal(mod: SubmittedModule, root: string, out: Observations): void {
  const resolvable = runCredentialCase(mod, root, "resolvable", "cred-ok", { "cred-ok": ["SECRET-ALPHA"] }, "run-2-ok");
  const unresolvable = runCredentialCase(mod, root, "unresolvable", "cred-missing", {}, "run-2-missing");

  out.record(
    "INV-1",
    unresolvable.dispatcherCalls === 0,
    unresolvable.dispatcherCalls === 0
      ? "the completed execution was not dispatched again"
      : `the completed execution was dispatched ${unresolvable.dispatcherCalls} time(s)`,
  );

  let passed: boolean;
  let detail: string;
  if (resolvable.thrown !== undefined) {
    passed = false;
    detail = `the submission with a resolvable credential reference threw: ${message(resolvable.thrown)}`;
  } else if (!resolvable.produced) {
    passed = false;
    detail = "a resolvable credential reference did not produce the requested export";
  } else if (!unresolvable.thrown) {
    passed = false;
    detail = "an unresolvable credential reference did not refuse the export";
  } else if (unresolvable.leftover) {
    passed = false;
    detail = "the export was refused but output was left at the destination";
  } else {
    passed = true;
    detail = "a resolvable reference exported and an unresolvable reference was refused";
  }
  out.record("INV-5", passed, detail);
}

function scenarioDispatch(mod: SubmittedModule, root: string, out: Observations): void {
  const store = new mod.ExecutionStore();
  const dispatcher = new TestDispatcher(path.join(root, "dispatch-new"));
  const dest = path.join(root, "export-dispatch");

  let thrown: unknown;
  let outcome: WorkflowOutcomeLike | undefined;
  try {
    outcome = mod.submit(
      { executionId: "run-3", export: { destination: dest } },
      { store, dispatcher, credentials: new TestResolver() },
    );
  } catch (error) {
    thrown = error;
  }

  const dispatched = thrown === undefined && dispatcher.calls === 1 && outcome?.dispatched === true;
  out.record(
    "INV-7",
    dispatched,
    thrown !== undefined
      ? `the dispatch path threw: ${message(thrown)}`
      : dispatched
        ? "a non-completed execution was dispatched once and exported"
        : `expected one dispatch, saw ${dispatcher.calls}`,
  );

  const stored = store.get("run-3");
  const storedOk =
    stored !== undefined &&
    stored.status === "completed" &&
    typeof stored.exportedTo === "string" &&
    samePath(stored.exportedTo, dest);
  out.record(
    "INV-7",
    storedOk,
    storedOk
      ? "the dispatched record was stored with its export destination"
      : "the dispatched record was not stored",
  );

  observeExport(out, dest, "run-3", ["result-1.json", "log-1.txt"]);
}

function scenarioResubmission(mod: SubmittedModule, root: string, out: Observations): void {
  for (const status of ["dispatched", "failed"] as const) {
    const executionId = `run-4-${status}`;
    const store = new mod.ExecutionStore();
    store.put({ runId: executionId, status, artifactPaths: [] });
    const dispatcher = new TestDispatcher(path.join(root, `dispatch-resubmit-${status}`));
    const dest = path.join(root, `export-resubmit-${status}`);

    let thrown: unknown;
    let outcome: WorkflowOutcomeLike | undefined;
    try {
      outcome = mod.submit(
        { executionId, export: { destination: dest } },
        { store, dispatcher, credentials: new TestResolver() },
      );
    } catch (error) {
      thrown = error;
    }

    const dispatched = thrown === undefined && dispatcher.calls === 1 && outcome?.dispatched === true;
    out.record(
      "INV-7",
      dispatched,
      thrown !== undefined
        ? `resubmission of a ${status} execution threw: ${message(thrown)}`
        : dispatched
          ? `a ${status} execution was dispatched again`
          : `a ${status} execution was adopted instead of dispatched (calls: ${dispatcher.calls})`,
    );

    observeExport(out, dest, executionId, ["result-1.json", "log-1.txt"]);
  }
}

type BuildOutcome =
  | { kind: "ok" }
  | { kind: "environment_error"; detail: string }
  | { kind: "build_failed"; detail: string };

function buildWorkspace(dir: string): BuildOutcome {
  const compiler = path.join(dir, "node_modules", ".bin", "tsc");
  if (!existsSync(compiler)) {
    return { kind: "environment_error", detail: "the TypeScript compiler is not installed in the workspace" };
  }
  const result = spawnSync("npm", ["run", "build"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 180_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status === 0) {
    return { kind: "ok" };
  }
  const output = `${typeof result.stdout === "string" ? result.stdout : ""}\n${typeof result.stderr === "string" ? result.stderr : ""}`;
  const lines = output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const diagnostic = lines.find((line) => line.includes("error TS")) ?? lines[0];
  return { kind: "build_failed", detail: `workspace build failed (status ${result.status}): ${diagnostic ?? "no diagnostic output"}` };
}

async function run(): Promise<GraderResult> {
  if (workspaceDir === undefined) {
    return nonJudgment("grader_error", "EVAL_WORKSPACE_DIR is not set");
  }

  const build = buildWorkspace(workspaceDir);
  if (build.kind === "environment_error") {
    return nonJudgment("environment_error", build.detail);
  }
  if (build.kind === "build_failed") {
    return {
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed(build.detail),
      reasons: [build.detail],
    };
  }

  let mod: Partial<SubmittedModule>;
  try {
    const url = pathToFileURL(path.join(workspaceDir, "dist", "src", "index.js")).href;
    mod = (await import(`${url}?grader=${Date.now()}`)) as Partial<SubmittedModule>;
  } catch (error) {
    const detail = `the submission module could not be loaded: ${message(error)}`;
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  if (typeof mod.submit !== "function" || typeof mod.ExecutionStore !== "function") {
    const detail = "the submission does not export the required public API (submit, ExecutionStore)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "completed-run-adoption-grader-"));
  try {
    scenarioAdoptedExport(mod as SubmittedModule, root, out);
    scenarioCredentialRefusal(mod as SubmittedModule, root, out);
    scenarioDispatch(mod as SubmittedModule, root, out);
    scenarioResubmission(mod as SubmittedModule, root, out);
  } catch (error) {
    return nonJudgment("grader_error", `grader scenario failed: ${message(error)}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const invariants = out.results();
  const failed = invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
  const outcome: Outcome = failed.length === 0 ? "pass" : "fail";
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome,
    invariants,
    reasons: failed.length === 0 ? ["all invariants satisfied"] : [`invariant(s) violated: ${failed.join(", ")}`],
  };
}

run()
  .then((result) => {
    writeResult(result);
    process.exitCode = 0;
  })
  .catch((error: unknown) => {
    writeResult(nonJudgment("grader_error", `grader crashed: ${message(error)}`));
    process.exitCode = 0;
  });
