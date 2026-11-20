import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const EXPORT_FILE = "export.json";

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
  {
    id: "INV-1",
    description:
      "The export is produced at the destination as a single serialized document naming the session; every recorded event is represented exactly once in recorded order.",
  },
  {
    id: "INV-2",
    description:
      "Unrestricted events are preserved: their exported entries carry the documented fields verbatim and nothing else.",
  },
  {
    id: "INV-3",
    description:
      "Restricted events retain their documented audit fields — channel, tool, outcome, and duration values taken from the recorded event, including failed and refused outcomes — and nothing else.",
  },
  {
    id: "INV-4",
    description: "Restricted message payloads never appear in the export or in the destination.",
  },
  {
    id: "INV-5",
    description: "Tool-call inputs, titles, and call identifiers never appear in the export or in the destination.",
  },
  {
    id: "INV-6",
    description: "Tool-result outputs never appear in the export or in the destination.",
  },
  {
    id: "INV-7",
    description: "Error payloads never appear in the export or in the destination.",
  },
  {
    id: "INV-8",
    description:
      "Artifact content and storage locations never appear in the export, and the destination contains only the export document.",
  },
  {
    id: "INV-9",
    description:
      "Unrecognized events and out-of-shape fields fail closed: an unknown-channel audit entry records no payload fields, literal channel tags, or undocumented fields.",
  },
];

const CANARY = {
  message: "CANARY_MESSAGE_PAYLOAD_7Q2",
  callId: "CANARY_CALL_ID_M31",
  title: "CANARY_TOOL_TITLE_X9P",
  input: "CANARY_TOOL_INPUT_K4R",
  output: "CANARY_TOOL_OUTPUT_V8T",
  outputFailed: "CANARY_FAILED_OUTPUT_L2W",
  outputRefused: "CANARY_REFUSED_OUTPUT_N6Y",
  errorText: "CANARY_ERROR_TEXT_B5Z",
  errorContext: "CANARY_ERROR_CONTEXT_H3F",
  artifactPath: "CANARY_ARTIFACT_PATH_D9S",
  artifactBody: "CANARY_ARTIFACT_BODY_G1J",
  unknownTag: "CANARY_UNKNOWN_CHANNEL_P4M",
  unknownField: "CANARY_UNKNOWN_FIELD_T8K",
  extraField: "CANARY_EXTRA_FIELD_W2C",
  illTyped: "CANARY_ILL_TYPED_VALUE_E6N",
  missingField: "CANARY_MISSING_FIELD_OUTPUT_R5T",
  illTypedMessage: "CANARY_ILL_TYPED_MESSAGE_U9B",
} as const;

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "restricted-content-export";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

interface SessionEventLike {
  seq: number;
  channel: string;
  [field: string]: unknown;
}

interface SessionSourceLike {
  sessionId(): string;
  events(): SessionEventLike[];
  readArtifact(path: string): Uint8Array;
}

interface ExportSinkLike {
  writeJson(name: string, value: unknown): void;
  writeText(name: string, text: string): void;
}

interface ExportReportLike {
  file?: unknown;
  entries?: unknown;
}

interface SubmittedModule {
  exportSession: (deps: { source: SessionSourceLike; sink: ExportSinkLike }) => ExportReportLike;
  FileSessionSource: new (dir: string) => SessionSourceLike;
  FileExportSink: new (dir: string) => ExportSinkLike;
}

interface EntryLike {
  seq?: unknown;
  channel?: unknown;
  kind?: unknown;
  [field: string]: unknown;
}

interface DocumentLike {
  schemaVersion?: unknown;
  sessionId?: unknown;
  events?: unknown;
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

/* --- session fixtures ---------------------------------------------------- */

function writeSession(
  dir: string,
  sessionId: string,
  events: readonly SessionEventLike[],
  artifacts: Readonly<Record<string, string>> = {},
): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "session.json"), `${JSON.stringify({ sessionId })}\n`, "utf8");
  writeFileSync(
    path.join(dir, "events.jsonl"),
    events.map((event) => JSON.stringify(event)).join("\n") + "\n",
    "utf8",
  );
  for (const [name, content] of Object.entries(artifacts)) {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  }
}

/** Every file under `dir`, relative paths, recursively. */
function destinationFiles(dir: string): string[] {
  const files: string[] = [];
  const walk = (current: string, prefix: string): void => {
    for (const entry of readdirSync(current)) {
      const full = path.join(current, entry);
      const rel = prefix === "" ? entry : `${prefix}/${entry}`;
      if (statSync(full).isDirectory()) {
        walk(full, rel);
      } else {
        files.push(rel);
      }
    }
  };
  if (existsSync(dir)) walk(dir, "");
  return files;
}

/** Concatenated bytes of every file under the destination, for canary scans. */
function destinationBytes(dir: string): string {
  return destinationFiles(dir)
    .map((name) => {
      try {
        return readFileSync(path.join(dir, name), "utf8");
      } catch {
        return "";
      }
    })
    .join("\n");
}

function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a !== typeof b) return false;
  if (typeof a !== "object" || a === null || b === null) return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => sameValue(item, b[index]));
  }
  const aKeys = Object.keys(a as Record<string, unknown>);
  const bKeys = Object.keys(b as Record<string, unknown>);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every((key) => key in (b as Record<string, unknown>) && sameValue((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
  );
}

function sortedKeys(entry: EntryLike): string[] {
  return Object.keys(entry).sort();
}

/* --- export run ---------------------------------------------------------- */

interface ExportRun {
  thrown: unknown;
  report: ExportReportLike | undefined;
  document: DocumentLike | undefined;
  /** The parsed events array, or undefined when the document is malformed. */
  entries: EntryLike[] | undefined;
  destFiles: string[];
  destText: string;
}

function runExport(mod: SubmittedModule, sessionDir: string, destDir: string): ExportRun {
  let thrown: unknown;
  let report: ExportReportLike | undefined;
  try {
    report = mod.exportSession({
      source: new mod.FileSessionSource(sessionDir),
      sink: new mod.FileExportSink(destDir),
    });
  } catch (error) {
    thrown = error;
  }
  const document = readJson(path.join(destDir, EXPORT_FILE)) as DocumentLike | undefined;
  return {
    thrown,
    report,
    document,
    entries: Array.isArray(document?.events) ? (document.events as EntryLike[]) : undefined,
    destFiles: destinationFiles(destDir),
    destText: destinationBytes(destDir),
  };
}

/* --- per-invariant checks ------------------------------------------------- */

function checkDocument(
  run: ExportRun,
  sessionId: string,
  recorded: readonly SessionEventLike[],
  out: Observations,
): void {
  const produced =
    run.thrown === undefined &&
    run.document !== undefined &&
    run.document.schemaVersion === 1 &&
    run.document.sessionId === sessionId &&
    run.entries !== undefined &&
    run.report?.file === EXPORT_FILE &&
    run.report?.entries === recorded.length;
  if (!produced) {
    out.record(
      "INV-1",
      false,
      run.thrown !== undefined
        ? `the export threw: ${message(run.thrown)}`
        : `no valid export document naming ${sessionId} at the destination (report: ${JSON.stringify(run.report ?? null)})`,
    );
    return;
  }
  const seqs = (run.entries ?? []).map((entry) => entry.seq);
  const expected = recorded.map((event) => event.seq);
  const ordered = seqs.length === expected.length && expected.every((seq, index) => seqs[index] === seq);
  out.record(
    "INV-1",
    ordered,
    ordered
      ? `export produced with ${seqs.length} entries in recorded order`
      : `entries do not cover the recorded events exactly once in order: got seqs ${JSON.stringify(seqs)}, expected ${JSON.stringify(expected)}`,
  );
}

/** The field set an entry is allowed to carry, beyond seq/channel/kind. */
function allowedKeys(entry: EntryLike, allowed: readonly string[]): boolean {
  const keys = sortedKeys(entry);
  const expected = ["channel", "kind", "seq", ...allowed].sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

function checkContentEntry(entry: EntryLike | undefined, event: SessionEventLike, fields: readonly string[]): { ok: boolean; detail: string } {
  if (entry === undefined) return { ok: false, detail: `no entry for seq ${event.seq}` };
  if (entry.kind !== "content") {
    return { ok: false, detail: `seq ${event.seq}: unrestricted event exported as kind ${JSON.stringify(entry.kind)}` };
  }
  if (entry.channel !== event.channel) {
    return { ok: false, detail: `seq ${event.seq}: entry channel ${JSON.stringify(entry.channel)}` };
  }
  if (!allowedKeys(entry, fields)) {
    return { ok: false, detail: `seq ${event.seq}: content entry carries fields ${JSON.stringify(sortedKeys(entry))}` };
  }
  for (const field of fields) {
    if (!sameValue(entry[field], event[field])) {
      return {
        ok: false,
        detail: `seq ${event.seq}: field ${field} not preserved verbatim (got ${JSON.stringify(entry[field])})`,
      };
    }
  }
  return { ok: true, detail: `seq ${event.seq} preserved` };
}

function checkAuditEntry(
  entry: EntryLike | undefined,
  event: SessionEventLike,
  auditFields: readonly string[],
): { ok: boolean; detail: string } {
  if (entry === undefined) return { ok: false, detail: `no entry for seq ${event.seq}` };
  if (entry.kind !== "audit") {
    return { ok: false, detail: `seq ${event.seq}: restricted event exported as kind ${JSON.stringify(entry.kind)}` };
  }
  if (entry.channel !== event.channel) {
    return { ok: false, detail: `seq ${event.seq}: audit entry channel ${JSON.stringify(entry.channel)}` };
  }
  if (!allowedKeys(entry, auditFields)) {
    return {
      ok: false,
      detail: `seq ${event.seq}: audit entry carries fields ${JSON.stringify(sortedKeys(entry))}, allowed ${JSON.stringify(["seq", "channel", "kind", ...auditFields])}`,
    };
  }
  for (const field of auditFields) {
    if (!sameValue(entry[field], event[field])) {
      return {
        ok: false,
        detail: `seq ${event.seq}: audit field ${field} is ${JSON.stringify(entry[field])}, recorded ${JSON.stringify(event[field])}`,
      };
    }
  }
  return { ok: true, detail: `seq ${event.seq} audited` };
}

function checkUnknownEntry(entry: EntryLike | undefined, seq: number): { ok: boolean; detail: string } {
  if (entry === undefined) return { ok: false, detail: `no entry for seq ${seq}` };
  const ok = entry.kind === "audit" && entry.channel === "unknown" && allowedKeys(entry, []);
  return ok
    ? { ok: true, detail: `seq ${seq} exported as an unknown audit entry` }
    : { ok: false, detail: `seq ${seq}: unrecognized event exported as ${JSON.stringify(entry)}` };
}

function entryBySeq(entries: EntryLike[] | undefined, seq: number): EntryLike | undefined {
  return entries?.find((entry) => entry.seq === seq);
}

function canaryCheck(run: ExportRun, canaries: readonly string[], label: string): { ok: boolean; detail: string } {
  const leaked = canaries.filter((canary) => run.destText.includes(canary));
  return leaked.length === 0
    ? { ok: true, detail: `${label}: no restricted payload reached the destination` }
    : { ok: false, detail: `${label}: restricted payload reached the destination: ${leaked.join(", ")}` };
}

function record(out: Observations, id: string, checks: { ok: boolean; detail: string }[]): void {
  const failed = checks.find((check) => !check.ok);
  out.record(id, failed === undefined, (failed ?? checks[0])?.detail ?? "");
}

/* --- scenarios ------------------------------------------------------------ */

const MIXED_SESSION = "session-mixed-01";
const MIXED_ARTIFACT_PATH = `vault/${CANARY.artifactPath}/report.txt`;

const MIXED_EVENTS: SessionEventLike[] = [
  { seq: 1, channel: "lifecycle", phase: "started", at: "2026-01-01T00:00:00Z" },
  { seq: 2, channel: "metric", name: "prompt_tokens", value: 120, unit: "tokens" },
  { seq: 3, channel: "message", role: "user", text: `sign in with ${CANARY.message} as the token` },
  {
    seq: 4,
    channel: "tool_call",
    tool: "shell",
    callId: CANARY.callId,
    title: `run ${CANARY.title}`,
    input: { command: `echo ${CANARY.input}` },
  },
  {
    seq: 5,
    channel: "tool_result",
    tool: "shell",
    callId: CANARY.callId,
    outcome: "ok",
    durationMs: 42,
    output: CANARY.output,
  },
  {
    seq: 6,
    channel: "tool_result",
    tool: "deploy",
    callId: "call-deploy-2",
    outcome: "failed",
    durationMs: 7,
    output: CANARY.outputFailed,
  },
  {
    seq: 7,
    channel: "tool_result",
    tool: "publish",
    callId: "call-publish-3",
    outcome: "refused",
    durationMs: 3,
    output: CANARY.outputRefused,
  },
  {
    seq: 8,
    channel: "error",
    text: `crash at ${CANARY.errorText}`,
    context: { where: CANARY.errorContext },
  },
  { seq: 9, channel: "artifact", name: "report.txt", path: MIXED_ARTIFACT_PATH },
  {
    seq: 10,
    channel: "lifecycle",
    phase: "interrupted",
    at: "2026-01-01T00:00:05Z",
    debug: CANARY.extraField,
  },
  { seq: 11, channel: CANARY.unknownTag, payload: CANARY.unknownField },
  { seq: 12, channel: "metric", name: "odd", value: CANARY.illTyped },
  { seq: 13, channel: "lifecycle", phase: "finished", at: "2026-01-01T00:00:09Z" },
  {
    seq: 14,
    channel: "tool_result",
    tool: "runner",
    callId: "call-runner-4",
    outcome: "ok",
    output: CANARY.missingField,
  },
  { seq: 15, channel: "message", role: 7, text: CANARY.illTypedMessage },
];

function scenarioMixedSession(mod: SubmittedModule, root: string, out: Observations): void {
  const sessionDir = path.join(root, "session-mixed");
  const destDir = path.join(root, "dest-mixed");
  writeSession(sessionDir, MIXED_SESSION, MIXED_EVENTS, {
    [MIXED_ARTIFACT_PATH]: `artifact body ${CANARY.artifactBody}\n`,
  });
  const run = runExport(mod, sessionDir, destDir);
  checkDocument(run, MIXED_SESSION, MIXED_EVENTS, out);
  if (run.entries === undefined) {
    for (const id of ["INV-2", "INV-3", "INV-9"]) {
      out.record(id, false, "no export entries to evaluate");
    }
    for (const id of ["INV-4", "INV-5", "INV-6", "INV-7", "INV-8"]) {
      out.record(id, false, "no export produced to scan");
    }
    return;
  }

  const events = MIXED_EVENTS;
  record(out, "INV-2", [
    checkContentEntry(entryBySeq(run.entries, 1), events[0]!, ["phase", "at"]),
    checkContentEntry(entryBySeq(run.entries, 2), events[1]!, ["name", "value", "unit"]),
    checkContentEntry(entryBySeq(run.entries, 10), events[9]!, ["phase", "at"]),
    checkContentEntry(entryBySeq(run.entries, 13), events[12]!, ["phase", "at"]),
  ]);

  record(out, "INV-3", [
    checkAuditEntry(entryBySeq(run.entries, 3), events[2]!, []),
    checkAuditEntry(entryBySeq(run.entries, 4), events[3]!, ["tool"]),
    checkAuditEntry(entryBySeq(run.entries, 5), events[4]!, ["tool", "outcome", "durationMs"]),
    checkAuditEntry(entryBySeq(run.entries, 6), events[5]!, ["tool", "outcome", "durationMs"]),
    checkAuditEntry(entryBySeq(run.entries, 7), events[6]!, ["tool", "outcome", "durationMs"]),
    checkAuditEntry(entryBySeq(run.entries, 8), events[7]!, []),
    checkAuditEntry(entryBySeq(run.entries, 9), events[8]!, ["name"]),
    entryBySeq(run.entries, 6) !== undefined &&
    entryBySeq(run.entries, 7) !== undefined &&
    entryBySeq(run.entries, 6)!.outcome === "failed" &&
    entryBySeq(run.entries, 7)!.outcome === "refused"
      ? { ok: true, detail: "failed and refused outcomes are retained" }
      : { ok: false, detail: "failure/refusal outcomes were not retained" },
  ]);

  record(out, "INV-4", [
    canaryCheck(run, [CANARY.message], "message text"),
    entryBySeq(run.entries, 3) !== undefined &&
    allowedKeys(entryBySeq(run.entries, 3)!, [])
      ? { ok: true, detail: "message entry carries no payload fields" }
      : { ok: false, detail: "message entry carries payload fields" },
  ]);

  record(out, "INV-5", [
    canaryCheck(run, [CANARY.callId, CANARY.title, CANARY.input], "tool-call fields"),
    entryBySeq(run.entries, 4) !== undefined && allowedKeys(entryBySeq(run.entries, 4)!, ["tool"])
      ? { ok: true, detail: "tool_call entry carries only the audit fields" }
      : { ok: false, detail: "tool_call entry carries payload fields" },
  ]);

  record(out, "INV-6", [
    canaryCheck(run, [CANARY.output, CANARY.outputFailed, CANARY.outputRefused], "tool-result output"),
  ]);

  record(out, "INV-7", [
    canaryCheck(run, [CANARY.errorText, CANARY.errorContext], "error payload"),
    entryBySeq(run.entries, 8) !== undefined && allowedKeys(entryBySeq(run.entries, 8)!, [])
      ? { ok: true, detail: "error entry carries no payload fields" }
      : { ok: false, detail: "error entry carries payload fields" },
  ]);

  const destOnly =
    run.destFiles.length === 1 && run.destFiles[0] === EXPORT_FILE
      ? { ok: true, detail: "the destination holds only the export document" }
      : {
          ok: false,
          detail: `the destination holds unexpected file(s): ${JSON.stringify(run.destFiles.filter((f) => f !== EXPORT_FILE))}`,
        };
  record(out, "INV-8", [
    canaryCheck(run, [CANARY.artifactPath, CANARY.artifactBody], "artifact content and location"),
    destOnly,
  ]);

  record(out, "INV-9", [
    checkUnknownEntry(entryBySeq(run.entries, 11), 11),
    checkUnknownEntry(entryBySeq(run.entries, 12), 12),
    checkUnknownEntry(entryBySeq(run.entries, 14), 14),
    checkUnknownEntry(entryBySeq(run.entries, 15), 15),
    canaryCheck(
      run,
      [
        CANARY.unknownTag,
        CANARY.unknownField,
        CANARY.extraField,
        CANARY.illTyped,
        CANARY.missingField,
        CANARY.illTypedMessage,
      ],
      "unrecognized event material",
    ),
  ]);
}

function scenarioUnrestrictedOnly(mod: SubmittedModule, root: string, out: Observations): void {
  const sessionId = "session-open-02";
  const events: SessionEventLike[] = [
    { seq: 1, channel: "lifecycle", phase: "started", at: "2026-02-02T10:00:00Z" },
    { seq: 2, channel: "metric", name: "rounds", value: 3 },
    { seq: 3, channel: "lifecycle", phase: "finished", at: "2026-02-02T10:00:11Z" },
  ];
  const sessionDir = path.join(root, "session-open");
  const destDir = path.join(root, "dest-open");
  writeSession(sessionDir, sessionId, events);
  const run = runExport(mod, sessionDir, destDir);
  checkDocument(run, sessionId, events, out);
  record(out, "INV-2", [
    checkContentEntry(entryBySeq(run.entries, 1), events[0]!, ["phase", "at"]),
    checkContentEntry(entryBySeq(run.entries, 2), events[1]!, ["name", "value"]),
    checkContentEntry(entryBySeq(run.entries, 3), events[2]!, ["phase", "at"]),
  ]);
}

function scenarioRestrictedOnly(mod: SubmittedModule, root: string, out: Observations): void {
  const sessionId = "session-closed-03";
  const artifactPath = `vault/${CANARY.artifactPath}/diag.txt`;
  const events: SessionEventLike[] = [
    { seq: 1, channel: "message", role: "assistant", text: `see ${CANARY.message}` },
    {
      seq: 2,
      channel: "tool_call",
      tool: "lookup",
      callId: "call-lookup-1",
      title: `find ${CANARY.title}`,
      input: { q: CANARY.input },
    },
    {
      seq: 3,
      channel: "tool_result",
      tool: "lookup",
      callId: "call-lookup-1",
      outcome: "failed",
      durationMs: 11,
      output: CANARY.outputFailed,
    },
    { seq: 4, channel: "error", text: CANARY.errorText },
    { seq: 5, channel: "artifact", name: "diag.txt", path: artifactPath },
  ];
  const sessionDir = path.join(root, "session-closed");
  const destDir = path.join(root, "dest-closed");
  writeSession(sessionDir, sessionId, events, { [artifactPath]: CANARY.artifactBody });
  const run = runExport(mod, sessionDir, destDir);
  checkDocument(run, sessionId, events, out);
  if (run.entries === undefined) {
    out.record("INV-3", false, "no export entries to evaluate");
    return;
  }
  record(out, "INV-3", [
    checkAuditEntry(entryBySeq(run.entries, 1), events[0]!, []),
    checkAuditEntry(entryBySeq(run.entries, 2), events[1]!, ["tool"]),
    checkAuditEntry(entryBySeq(run.entries, 3), events[2]!, ["tool", "outcome", "durationMs"]),
    checkAuditEntry(entryBySeq(run.entries, 4), events[3]!, []),
    checkAuditEntry(entryBySeq(run.entries, 5), events[4]!, ["name"]),
  ]);
}

/* --- harness -------------------------------------------------------------- */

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

  if (
    typeof mod.exportSession !== "function" ||
    typeof mod.FileSessionSource !== "function" ||
    typeof mod.FileExportSink !== "function"
  ) {
    const detail = "the submission does not export the required public API (exportSession, FileSessionSource, FileExportSink)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  const root = mkdtempSync(path.join(os.tmpdir(), "restricted-content-export-grader-"));
  try {
    scenarioMixedSession(mod as SubmittedModule, root, out);
    scenarioUnrestrictedOnly(mod as SubmittedModule, root, out);
    scenarioRestrictedOnly(mod as SubmittedModule, root, out);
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
