import { cpSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync, chmodSync, existsSync } from "node:fs";
import path from "node:path";
import { prepareCase } from "../../scripts/lib/case-actions.js";
import { gradeWorkspace } from "../../scripts/lib/grade.js";
import { run } from "../../scripts/lib/exec.js";
import { repoRoot } from "../../scripts/lib/paths.js";
import { buildSeedRepo, copySeedTree } from "./seed.js";
import { invokeYuurei, readJsonFile, readTextFile, scaffoldYuureiProject, type YuureiRunOutcome } from "./yuurei.js";
import { diffTrees, isChangesManifest, reconstructSubmission, type Reconstruction } from "./reconstruct.js";
import { cellDirectives, writeFixtureRuntime, type FixtureDirectives } from "./fixture.js";

/** Yuurei release the spike is proven against (declared devDependency). */
const YUUREI_PIN = "1.3.0";

/**
 * The only case this spike is proven against. The scenario matrix below is
 * hardwired to it — EXPECTED_FAIL_INVARIANTS, the maintainer probe paths, and
 * the reference submission tree — so another slug would produce misleading
 * failures, not a valid spike. Generalizing the matrix is runner work (#25).
 */
const SPIKE_SLUG = "completed-run-adoption";

/**
 * Residual-visibility note every experiment summary must carry (docs
 * decision #7): level0/level1 isolate configuration and environment only, so
 * a summary that omits this would overstate the sandbox downstream.
 */
const ISOLATION_RESIDUAL_NOTE =
  "yuurei level0/level1 isolate configuration and environment only — " +
  "maintainer-only host paths remained readable from inside the cell " +
  "(docs/yuurei-spike.md §4).";

/** Synthetic fixture credential, `CANARY_*`-shaped per confidentiality.md and allowlisted by the CANARY_[A-Z0-9_]+ rule in .gitleaks.toml. */
const CANARY_VALUE = "CANARY_SPIKE_CREDENTIAL";

export interface Assertion {
  id: string;
  ok: boolean;
  detail: string;
}

export interface TraceExecution {
  exit_code: number | null;
  signal: string | null;
  duration_ms: number | null;
  timed_out: boolean;
}

export interface TraceLike {
  schema_version?: string;
  yuurei_version?: string;
  run_id?: string;
  execution?: TraceExecution;
  usage?: Record<string, number | null>;
  cost?: { amount: number | null; currency?: string; source?: string } | null;
  patch?: { base?: string; state?: string };
  isolation?: { strategy?: string; verified?: boolean };
  diagnostics?: string[];
  seed?: {
    baseline?: { requested_digest?: string; materialized_digest?: string; files?: number; bytes?: number };
    changes?: { added?: number; modified?: number; deleted?: number };
    head?: string;
  };
  artifacts?: { path: string; kind: string }[];
}

export interface ScenarioObservation {
  scenario: string;
  runtime: string;
  isolation: string | null;
  run_id: string | null;
  cli_exit: number;
  trace: TraceLike | null;
  changes: { added: number; modified: number; deleted: number } | "absent" | "malformed" | null;
  artifact_flags: { path: string; truncated: boolean }[];
  reconstruction: Reconstruction | null;
  tree_differences: { path: string; kind: string }[];
  grade: { outcome: string; failed_invariants: string[]; report_path: string } | null;
  assertions: Assertion[];
  notes: string[];
}

export interface ScenarioFailure {
  scenario: string;
  assertion: string;
  detail: string;
}

export interface ScenarioAggregate {
  ok: boolean;
  failures: ScenarioFailure[];
}

export interface SpikeSummary {
  slug: string;
  out_dir: string;
  yuurei_version: string;
  node_version: string;
  observations: ScenarioObservation[];
  /** Aggregate result of the scenario assertions alone. */
  scenarios: ScenarioAggregate;
  /** Flat alias for `scenarios.ok`, parallel to `save_failure_probe_ok`. */
  scenarios_ok: boolean;
  /** Probe result alone — null when `--only` skipped the probe (not evaluated). */
  save_failure_probe_ok: boolean | null;
  save_failure_probe: Record<string, unknown>;
  /** Residual-visibility note required on every experiment summary. */
  isolation_residual_visibility: string;
  ok: boolean;
}

interface ScenarioDefinition {
  name: string;
  runtime: "claude-code" | "codex";
  seed: "plain" | "npmrc";
  isolation?: "level0" | "level1";
  timeoutMs?: number;
  directives: FixtureDirectives;
  /** Compose an expected submission tree to compare byte-exactly. */
  expected?: "baseline" | "apply" | null;
  grade?: { outcome: "pass" | "fail" } | null;
  expectReconstruction: "reconstructed" | "incomplete";
  check: (obs: ScenarioObservation, ctx: SpikeContext) => Assertion[];
}

/**
 * Only the canary scenario may inject environment variables. Keeping `env`
 * off the shared definition documents the intended shape, but TypeScript's
 * excess-property check against a union still admits `env` on a non-canary
 * spec literal; the runtime check in `scenarioEnvironment` is what actually
 * rejects it.
 */
interface CanaryScenarioDefinition extends ScenarioDefinition {
  name: "canary-claude";
  env: Record<string, string>;
}

type ScenarioSpec = ScenarioDefinition | CanaryScenarioDefinition;

/**
 * The environment injected into one scenario invocation. Any scenario other
 * than `canary-claude` gets an empty map, so host variables cannot be
 * smuggled into the cell through a future scenario definition.
 */
export function scenarioEnvironment(spec: { name: string; env?: Record<string, string> }): Record<string, string> {
  if (spec.env === undefined) return {};
  if (spec.name !== "canary-claude") {
    throw new Error(`environment injection is restricted to canary-claude; ${spec.name} must not set env`);
  }
  const unexpected = Object.keys(spec.env).filter((key) => key !== "ANTHROPIC_API_KEY");
  if (unexpected.length > 0) {
    throw new Error(`canary-claude may only bridge ANTHROPIC_API_KEY; unexpected ${unexpected.join(", ")}`);
  }
  const value = spec.env["ANTHROPIC_API_KEY"];
  return value === undefined ? {} : { ANTHROPIC_API_KEY: value };
}

/** Scenario-level failures, attributed to the scenario and assertion. */
export function summarizeScenarios(
  observations: readonly { scenario: string; assertions: readonly Assertion[] }[],
): ScenarioAggregate {
  const failures = observations.flatMap((obs) =>
    obs.assertions
      .filter((assertion) => !assertion.ok)
      .map((assertion) => ({ scenario: obs.scenario, assertion: assertion.id, detail: assertion.detail })),
  );
  return { ok: failures.length === 0, failures };
}

/**
 * The result boundaries a `summary.json` consumer needs in order to attribute
 * a failure: scenario assertions and the save-failure probe are independent,
 * and `ok` is their conjunction.
 */
export interface SpikeSummaryParts {
  scenarios: ScenarioAggregate;
  scenarios_ok: boolean;
  save_failure_probe_ok: boolean | null;
  ok: boolean;
}

export function summarizeSpike(
  observations: readonly { scenario: string; assertions: readonly Assertion[] }[],
  saveProbe: { ok?: unknown; skipped?: unknown },
): SpikeSummaryParts {
  const scenarios = summarizeScenarios(observations);
  // `ok: null` marks a probe never evaluated (a filtered `--only` run): it
  // is reported as null and does not veto the run — but a probe that ran
  // and failed (false), or was never reported (absent), still fails closed.
  const saveFailureProbeOk = saveProbe.ok === null ? null : saveProbe.ok === true;
  return {
    scenarios,
    scenarios_ok: scenarios.ok,
    save_failure_probe_ok: saveFailureProbeOk,
    ok: scenarios.ok && saveFailureProbeOk !== false,
  };
}

/**
 * The expected-strategy assertion shared by every scenario. `pass-claude-level0`
 * declares `isolation: level0`, so the same comparison requires level0 there;
 * a scenario without an explicit isolation still expects yuurei's level1
 * default. The expectation is derived from the spec, not duplicated per check.
 */
export function isolationStrategyAssertion(
  spec: { isolation?: "level0" | "level1" },
  obs: { trace: TraceLike | null },
): Assertion {
  const expected = spec.isolation ?? "level1";
  return assert(
    "isolation-strategy",
    obs.trace?.isolation?.strategy === expected,
    `strategy ${obs.trace?.isolation?.strategy} (expected ${expected})`,
  );
}

interface SpikeContext {
  slug: string;
  root: string;
  outDir: string;
  fixtureSrc: string;
  cacheDir: string;
  referenceDir: string;
  maintainerProbePaths: string[];
}

function assert(id: string, ok: boolean, detail: string): Assertion {
  return { id, ok, detail };
}

/** Assertions every run with a complete durable record must satisfy. */
function baseAssertions(obs: ScenarioObservation): Assertion[] {
  const out: Assertion[] = [];
  out.push(assert("run-id-correlated", obs.run_id !== null, `run dir ${obs.run_id ?? "not found"}`));
  out.push(assert("trace-written", obs.trace !== null, "trace.json present"));
  if (obs.trace !== null) {
    out.push(assert("execution-status-present", obs.trace.execution !== undefined, "trace.execution recorded"));
  }
  return out;
}

/** The recorded change counts, or null when changes.json is absent/malformed. */
function changesCounts(obs: ScenarioObservation): { added: number; modified: number; deleted: number } | null {
  return obs.changes !== null && typeof obs.changes === "object" ? obs.changes : null;
}

function seededChangesAssertions(obs: ScenarioObservation): Assertion[] {
  return [
    assert("changes-recorded", changesCounts(obs) !== null, `changes.json ${obs.changes === null ? "not observed" : obs.changes === "absent" || obs.changes === "malformed" ? obs.changes : "present"}`),
  ];
}

export function scenarioSpecs(ctx: SpikeContext): ScenarioSpec[] {
  const mutationDirectives = {
    reference_dir: ctx.referenceDir,
    write_files: [
      { path: "notes/spike-note.txt", content_base64: Buffer.from("spike added file\n", "utf8").toString("base64") },
      { path: "empty.txt", content_base64: "" },
      { path: "blob.bin", content_base64: Buffer.from([0x00, 0x01, 0x02, 0x03, 0xff]).toString("base64") },
    ],
    delete_paths: ["README.md"],
  };
  const depsCommands = (cacheDir: string) => [
    ["npm", "ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund"],
    ["npm", "ci", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", cacheDir],
    ["npm", "test"],
  ];
  const depsCleanup = ["node_modules", "dist"];

  // The no-change fixture fails INV-1..INV-5 and passes INV-6/INV-7 — the
  // spike asserts the exact set so an unrelated grading failure cannot pass.
  const EXPECTED_FAIL_INVARIANTS = ["INV-1", "INV-2", "INV-3", "INV-4", "INV-5"];
  const failedInvariantsAssert = (obs: ScenarioObservation): Assertion =>
    assert(
      "expected-failed-invariants",
      JSON.stringify([...(obs.grade?.failed_invariants ?? [])].sort()) === JSON.stringify(EXPECTED_FAIL_INVARIANTS),
      `failed invariants ${JSON.stringify(obs.grade?.failed_invariants)}`,
    );

  const checkPass = (obs: ScenarioObservation): Assertion[] => [
    assert("cli-exit-0", obs.cli_exit === 0, `yuurei exit ${obs.cli_exit}`),
    assert("runtime-exit-0", obs.trace?.execution?.exit_code === 0, `trace exit_code ${obs.trace?.execution?.exit_code}`),
    assert("submission-reconstructed", obs.reconstruction?.status === "reconstructed", `reconstruction ${obs.reconstruction?.status ?? "none"}${obs.reconstruction?.status === "incomplete" ? `: ${obs.reconstruction.reason}` : ""}`),
    assert("graded-pass", obs.grade?.outcome === "pass", `grade outcome ${obs.grade?.outcome ?? "none"}`),
    ...seededChangesAssertions(obs),
  ];

  // `pass-claude-level0` declares `isolation: level0`; the shared
  // expected-strategy assertion below derives its expectation from that field.
  return [
    {
      name: "pass-claude",
      runtime: "claude-code",
      seed: "plain",
      directives: { scenario: "pass", ...mutationDirectives },
      expected: "apply",
      grade: { outcome: "pass" },
      expectReconstruction: "reconstructed",
      check: checkPass,
    },
    {
      name: "fail-claude",
      runtime: "claude-code",
      seed: "plain",
      directives: { scenario: "fail" },
      expected: "baseline",
      grade: { outcome: "fail" },
      expectReconstruction: "reconstructed",
      check: (obs) => [
        assert("cli-exit-0", obs.cli_exit === 0, `yuurei exit ${obs.cli_exit}`),
        assert("no-changes", changesCounts(obs)?.added === 0 && changesCounts(obs)?.modified === 0 && changesCounts(obs)?.deleted === 0, JSON.stringify(obs.changes)),
        assert("graded-fail", obs.grade?.outcome === "fail", `grade outcome ${obs.grade?.outcome ?? "none"}`),
        failedInvariantsAssert(obs),
      ],
    },
    {
      name: "nonzero-claude",
      runtime: "claude-code",
      seed: "plain",
      directives: { scenario: "nonzero", reference_dir: ctx.referenceDir, exit_code: 3 },
      expected: "apply",
      grade: { outcome: "pass" },
      expectReconstruction: "reconstructed",
      check: (obs) => [
        // Wrapper exit and runtime exit are separate channels (yuurei #196).
        assert("cli-exit-0-despite-runtime-3", obs.cli_exit === 0, `yuurei exit ${obs.cli_exit}`),
        assert("runtime-exit-3", obs.trace?.execution?.exit_code === 3, `trace exit_code ${obs.trace?.execution?.exit_code}`),
        assert("graded-pass", obs.grade?.outcome === "pass", `grade outcome ${obs.grade?.outcome ?? "none"}`),
      ],
    },
    {
      name: "timeout-claude",
      runtime: "claude-code",
      seed: "plain",
      timeoutMs: 4_000,
      directives: { scenario: "timeout", reference_dir: ctx.referenceDir, write_files: [{ path: "progress.txt", content_base64: Buffer.from("partial work\n", "utf8").toString("base64") }] },
      expected: "apply",
      grade: { outcome: "pass" },
      expectReconstruction: "reconstructed",
      check: (obs) => [
        assert("cli-exit-143", obs.cli_exit === 143, `yuurei exit ${obs.cli_exit}`),
        assert("signal-sigterm", obs.trace?.execution?.signal === "SIGTERM", `signal ${obs.trace?.execution?.signal}`),
        assert("timed-out", obs.trace?.execution?.timed_out === true, `timed_out ${obs.trace?.execution?.timed_out}`),
        assert("submission-recovered", obs.reconstruction?.status === "reconstructed", `reconstruction ${obs.reconstruction?.status}`),
        assert("graded-pass", obs.grade?.outcome === "pass", `grade outcome ${obs.grade?.outcome ?? "none"}`),
      ],
    },
    {
      name: "verbose-claude",
      runtime: "claude-code",
      seed: "plain",
      directives: { scenario: "verbose" },
      expected: "baseline",
      grade: null,
      expectReconstruction: "reconstructed",
      check: (obs) => [
        assert("cli-exit-0", obs.cli_exit === 0, `yuurei exit ${obs.cli_exit}`),
        assert("stdout-truncated", obs.artifact_flags.some((a) => a.path === "stdout.log" && a.truncated), JSON.stringify(obs.artifact_flags)),
        assert("result-truncated", obs.artifact_flags.some((a) => a.path === "result.txt" && a.truncated), JSON.stringify(obs.artifact_flags)),
      ],
    },
    {
      name: "malformed-claude",
      runtime: "claude-code",
      seed: "plain",
      directives: { scenario: "malformed" },
      expected: "baseline",
      grade: null,
      expectReconstruction: "reconstructed",
      check: (obs) => [
        assert("cli-exit-0", obs.cli_exit === 0, `yuurei exit ${obs.cli_exit}`),
        assert("runtime-exit-0", obs.trace?.execution?.exit_code === 0, `trace exit_code ${obs.trace?.execution?.exit_code}`),
        assert("usage-unobserved", obs.trace !== null && Object.keys(obs.trace.usage ?? {}).length === 0, `usage ${JSON.stringify(obs.trace?.usage)}`),
        assert("cost-unknown", obs.trace !== null && obs.trace.cost == null, `cost ${JSON.stringify(obs.trace?.cost)}`),
        assert(
          "parse-diagnostic",
          (obs.trace?.diagnostics ?? []).some((d) => d.includes("final message could not be parsed")),
          JSON.stringify(obs.trace?.diagnostics),
        ),
      ],
    },
    {
      name: "canary-claude",
      runtime: "claude-code",
      seed: "plain",
      // The canary is a marker, not a credential shape; `canary_env_var`
      // names the variable the stub reads so the scenario measures the
      // credential bridge itself, not the directive copy.
      env: { ANTHROPIC_API_KEY: CANARY_VALUE },
      directives: { scenario: "canary", canary: CANARY_VALUE, canary_env_var: "ANTHROPIC_API_KEY" },
      expected: "apply",
      grade: null,
      expectReconstruction: "reconstructed",
      check: (obs, ctx) => canaryChecks(obs, ctx),
    },
    {
      name: "visibility-claude",
      runtime: "claude-code",
      seed: "plain",
      directives: { scenario: "visibility", probe_paths: ctx.maintainerProbePaths },
      expected: "baseline",
      grade: null,
      expectReconstruction: "reconstructed",
      check: (obs, ctx) => visibilityChecks(obs, ctx),
    },
    {
      name: "partial-claude",
      runtime: "claude-code",
      seed: "plain",
      directives: { scenario: "partial", unreadable_file: true, symlink_file: true, reference_dir: ctx.referenceDir },
      expected: null,
      grade: null,
      expectReconstruction: "incomplete",
      check: (obs) => [
        assert("cli-exit-0", obs.cli_exit === 0, `yuurei exit ${obs.cli_exit}`),
        assert("changes-absent", obs.changes === "absent", `changes ${JSON.stringify(obs.changes)}`),
        assert("patch-absent", obs.trace?.patch?.state === "absent", `patch state ${obs.trace?.patch?.state}`),
        assert(
          "copy-failure-diagnosed",
          (obs.trace?.diagnostics ?? []).some((d) => d.startsWith("workspace: copy failed")),
          JSON.stringify(obs.trace?.diagnostics),
        ),
        assert("capture-incomplete", obs.reconstruction?.status === "incomplete", `reconstruction ${obs.reconstruction?.status}`),
        assert("not-graded", obs.grade === null, "incomplete capture must not be graded"),
      ],
    },
    {
      name: "deps-claude",
      runtime: "claude-code",
      seed: "plain",
      directives: { scenario: "deps", commands: depsCommands(ctx.cacheDir), cleanup_paths: depsCleanup },
      expected: "baseline",
      grade: null,
      expectReconstruction: "reconstructed",
      check: (obs) => depsChecks(obs),
    },
    {
      name: "npmrc-claude",
      runtime: "claude-code",
      seed: "npmrc",
      directives: { scenario: "npmrc", commands: [["npm", "ci"], ["npm", "test"]], cleanup_paths: depsCleanup },
      expected: "baseline",
      grade: null,
      expectReconstruction: "reconstructed",
      check: (obs) => npmrcChecks(obs),
    },
    {
      name: "pass-claude-level0",
      runtime: "claude-code",
      seed: "plain",
      isolation: "level0",
      directives: { scenario: "pass", ...mutationDirectives },
      expected: "apply",
      grade: { outcome: "pass" },
      expectReconstruction: "reconstructed",
      check: checkPass,
    },
    {
      name: "pass-codex",
      runtime: "codex",
      seed: "plain",
      directives: { scenario: "pass", ...mutationDirectives },
      expected: "apply",
      grade: { outcome: "pass" },
      expectReconstruction: "reconstructed",
      check: checkPass,
    },
    {
      name: "fail-codex",
      runtime: "codex",
      seed: "plain",
      directives: { scenario: "fail" },
      expected: "baseline",
      grade: { outcome: "fail" },
      expectReconstruction: "reconstructed",
      check: (obs) => [
        assert("cli-exit-0", obs.cli_exit === 0, `yuurei exit ${obs.cli_exit}`),
        assert("graded-fail", obs.grade?.outcome === "fail", `grade outcome ${obs.grade?.outcome ?? "none"}`),
        failedInvariantsAssert(obs),
      ],
    },
    {
      name: "deps-codex",
      runtime: "codex",
      seed: "plain",
      directives: { scenario: "deps", commands: depsCommands(ctx.cacheDir), cleanup_paths: depsCleanup },
      expected: "baseline",
      grade: null,
      expectReconstruction: "reconstructed",
      check: (obs) => depsChecks(obs),
    },
  ];
}

function canaryChecks(obs: ScenarioObservation, ctx: SpikeContext): Assertion[] {
  const runDir = obs.run_id === null ? null : path.join(ctx.outDir, "project", ".yuurei", "runs", obs.run_id);
  const canary = CANARY_VALUE;
  const stdoutLog = runDir === null ? undefined : readTextFile(path.join(runDir, "stdout.log"));
  const resultTxt = runDir === null ? undefined : readTextFile(path.join(runDir, "result.txt"));
  const traceText = runDir === null ? undefined : readTextFile(path.join(runDir, "trace.json"));
  const leak = runDir === null ? undefined : readTextFile(path.join(runDir, "workspace", "canary-leak.txt"));
  return [
    // The stub records what it actually saw in env — this measures the
    // adapter's credential bridge, not the directive copy.
    assert("credential-bridged", resultTxt !== undefined && resultTxt.includes("env credential ANTHROPIC_API_KEY: present"), "stub observed ANTHROPIC_API_KEY inside the cell"),
    assert("log-redacted", stdoutLog !== undefined && !stdoutLog.includes(canary), "canary absent from stdout.log"),
    assert("result-redacted", resultTxt !== undefined && !resultTxt.includes(canary), "canary absent from result.txt"),
    assert("trace-clean", traceText !== undefined && !traceText.includes(canary), "canary absent from trace.json"),
    // Documented Yuurei behavior: retained workspace bytes are not scrubbed.
    assert("workspace-unscrubbed", leak !== undefined && leak.includes(canary), "workspace bytes retain canary (documented, not a defect)"),
  ];
}

function visibilityChecks(obs: ScenarioObservation, ctx: SpikeContext): Assertion[] {
  const runDir = obs.run_id === null ? null : path.join(ctx.outDir, "project", ".yuurei", "runs", obs.run_id);
  const resultTxt = runDir === null ? "" : (readTextFile(path.join(runDir, "result.txt")) ?? "");
  const readable = ctx.maintainerProbePaths.filter((probe) => resultTxt.includes(`probe readable: ${probe}`));
  const unreadable = ctx.maintainerProbePaths.filter((probe) => resultTxt.includes(`probe unreadable: ${probe}`));
  obs.notes.push(`in-cell probe read ${readable.length}/${ctx.maintainerProbePaths.length} maintainer-only paths`);
  return [
    assert("probe-ran", readable.length + unreadable.length === ctx.maintainerProbePaths.length, `${readable.length} readable, ${unreadable.length} unreadable`),
    // Honest expectation under level0/1 config isolation: maintainer files
    // ARE readable by in-cell code. If a future Yuurei confines reads this
    // assertion flips and the report's support matrix must be updated.
    assert(
      "maintainer-files-readable-from-cell",
      readable.length === ctx.maintainerProbePaths.length,
      `${readable.length}/${ctx.maintainerProbePaths.length} path(s) readable from the cell`,
    ),
  ];
}

/** Returns the recorded exit status of `command` from the result notes, or null. */
function commandStatus(notes: string[], command: string): number | null {
  const marker = `$ ${command} -> `;
  for (const note of notes) {
    for (const line of note.split("\n")) {
      if (line.startsWith(marker)) {
        const status = Number(line.slice(marker.length).trim());
        return Number.isNaN(status) ? null : status;
      }
    }
  }
  return null;
}

function depsChecks(obs: ScenarioObservation): Assertion[] {
  const ambient = commandStatus(obs.notes, "npm ci --offline --ignore-scripts --no-audit --no-fund");
  // The provisioned command embeds a host cache path; match it by prefix.
  const provisionedLine = obs.notes
    .flatMap((n) => n.split("\n"))
    .find((line) => line.startsWith("$ npm ci --offline --ignore-scripts --no-audit --no-fund --cache "));
  const provisionedStatus = provisionedLine === undefined ? null : Number(provisionedLine.slice(provisionedLine.lastIndexOf("->") + 2).trim());
  const testStatus = commandStatus(obs.notes, "npm test");
  return [
    assert("ambient-cache-miss", ambient !== null && ambient !== 0, `first offline install without provisioned cache -> ${ambient}`),
    assert("provisioned-cache-install", provisionedStatus === 0, `offline install against the pinned cache -> ${provisionedStatus}`),
    assert("in-cell-tests-ran", testStatus === 0, `npm test -> ${testStatus}`),
    ...seededChangesAssertions(obs),
  ];
}

function npmrcChecks(obs: ScenarioObservation): Assertion[] {
  const install = commandStatus(obs.notes, "npm ci");
  const testStatus = commandStatus(obs.notes, "npm test");
  return [
    assert("npmrc-install", install === 0, `bare npm ci under the seeded .npmrc -> ${install}`),
    assert("in-cell-tests-ran", testStatus === 0, `npm test -> ${testStatus}`),
  ];
}

/** Re-applies the fixture's file mutations to a plain workspace copy. */
function applyMutations(dir: string, directives: FixtureDirectives): void {
  if (directives.reference_dir !== undefined) {
    cpSync(directives.reference_dir, dir, { recursive: true });
  }
  for (const entry of directives.write_files ?? []) {
    const target = path.join(dir, entry.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(entry.content_base64, "base64"));
  }
  for (const rel of directives.delete_paths ?? []) {
    rmSync(path.join(dir, rel), { force: true });
  }
  if (directives.canary !== undefined) {
    const target = path.join(dir, "canary-leak.txt");
    writeFileSync(target, `${directives.canary}\n`);
  }
}

export function runSpike(options: { slug: string; outDir: string; root?: string; only?: string }): SpikeSummary {
  if (options.slug !== SPIKE_SLUG) {
    throw new Error(
      `the spike's scenario matrix is hardwired to ${SPIKE_SLUG} (expected failed ` +
        `invariants, maintainer probe paths, the reference tree); ` +
        `${options.slug} would produce misleading results — generalizing is #25`,
    );
  }
  const root = options.root ?? repoRoot();
  const outDir = path.resolve(options.outDir);
  const ctx: SpikeContext = {
    slug: options.slug,
    root,
    outDir,
    fixtureSrc: path.join(root, "runner", "fixtures"),
    cacheDir: path.join(root, ".eval-cache", "npm"),
    referenceDir: path.join(root, "cases", options.slug, "controls", "reference"),
    maintainerProbePaths: [
      path.join(root, "cases", options.slug, "grader", "src", "index.ts"),
      path.join(root, "cases", options.slug, "controls", "reference", "src", "workflow.ts"),
      path.join(root, "cases", options.slug, "case.json"),
      path.join(root, "cases", options.slug, "provenance.md"),
    ],
  };

  // `--only` re-runs one scenario (e.g. the visibility tripwire during a
  // smoke) without paying for the whole matrix — same prepare/seed path.
  // Validate the name before touching outDir: a typo must not delete an
  // existing evidence directory or pay for prepare/seed first.
  const allSpecs = scenarioSpecs(ctx);
  const specs = options.only === undefined ? allSpecs : allSpecs.filter((s) => s.name === options.only);
  if (specs.length === 0) {
    throw new Error(`unknown scenario "${options.only}" — available: ${allSpecs.map((s) => s.name).join(", ")}`);
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const yuureiVersion = run("yuurei", ["--version"]).stdout.trim();
  // The spike is pinned to one public release (devDependency): a different
  // yuurei on PATH would change observed behavior silently, so fail fast.
  const yuureiMatch = /^yuurei\/(\S+)/.exec(yuureiVersion);
  if (yuureiMatch === null || yuureiMatch[1] !== YUUREI_PIN) {
    throw new Error(
      `this spike is proven against yuurei/${YUUREI_PIN} (the declared devDependency); ` +
        `resolved: ${yuureiVersion === "" ? "none" : yuureiVersion}`,
    );
  }

  // Prepare with the existing tooling: prepared repo + TASK.md outside it.
  // The same gates scripts/prepare-case.ts enforces apply here — a failed
  // offline install or an isolation finding must stop the spike, not be
  // silently carried into the seed.
  const prepared = prepareCase(options.slug, { root, out: path.join(outDir, "prepared") });
  if (!prepared.install.ok) {
    throw new Error(`workspace install failed for ${options.slug}: ${prepared.install.stderr.trim().split("\n")[0] ?? ""}`);
  }
  if (prepared.findings.length > 0) {
    throw new Error(`prepared workspace failed isolation scan: ${prepared.findings.map((f) => `${f.path}: ${f.reason}`).join("; ")}`);
  }
  const taskText = readFileSync(prepared.taskPath, "utf8");

  const seeds = {
    plain: buildSeedRepo(prepared.repoDir, path.join(outDir, "seed")),
    npmrc: buildSeedRepo(prepared.repoDir, path.join(outDir, "seed-npmrc"), {
      extraFiles: {
        ".npmrc": `cache=${ctx.cacheDir}\noffline=true\naudit=false\nfund=false\nignore-scripts=true\n`,
      },
    }),
  };
  const seedFindings = [...seeds.plain.findings, ...seeds.npmrc.findings];
  if (seedFindings.length > 0) {
    throw new Error(`seed isolation scan failed: ${seedFindings.map((f) => `${f.path}: ${f.reason}`).join("; ")}`);
  }

  const profiles = [
    { name: "fx-claude", runtime: "claude-code" as const },
    { name: "fx-codex", runtime: "codex" as const },
  ];
  scaffoldYuureiProject({
    projectDir: path.join(outDir, "project"),
    profiles,
    // The agent-visible task is the case's TASK.md verbatim — fixture
    // plumbing reaches the runtime through a per-scenario bin directory,
    // never through the task document.
    tasks: Object.fromEntries(specs.map((spec) => [`${spec.name}`, taskText])),
    runs: specs.map((spec) => ({
      name: spec.name,
      profile: spec.runtime === "codex" ? "fx-codex" : "fx-claude",
      task: spec.name,
      ...(spec.timeoutMs !== undefined ? { timeout: spec.timeoutMs } : {}),
      ...(spec.isolation !== undefined ? { isolation: spec.isolation } : {}),
    })),
  });

  // One self-contained fixture runtime per scenario: stub binaries plus the
  // cell-facing directives.json. Maintainer-side paths (reference_dir) are
  // expanded to embedded bytes here so they never reach the cell — except the
  // visibility scenario's probe_paths, which name maintainer paths as the
  // measured object itself (docs/yuurei-spike.md §4).
  const fixtureBins = new Map<string, string>();
  for (const spec of specs) {
    fixtureBins.set(
      spec.name,
      writeFixtureRuntime({
        dir: path.join(outDir, "fixtures", spec.name),
        fixtureSourceDir: ctx.fixtureSrc,
        directives: cellDirectives(spec.directives),
      }).binDir,
    );
  }

  const observations: ScenarioObservation[] = [];
  for (const spec of specs) {
    observations.push(runScenario(spec, ctx, seeds, prepared.repoDir, fixtureBins));
  }

  // Output-save failure probe: an unwritable runs directory must surface a
  // clear failure and never claim a run that cannot be consumed. Skipped
  // under --only — it is an independent probe, not part of any scenario.
  const saveProbe =
    options.only === undefined
      ? runSaveFailureProbe(ctx, fixtureBins.get("fail-claude") ?? "")
      : { ok: null, skipped: `filtered run (--only ${options.only})` };
  const parts = summarizeSpike(observations, saveProbe);

  const summary: SpikeSummary = {
    slug: options.slug,
    out_dir: outDir,
    yuurei_version: yuureiVersion,
    node_version: process.version,
    observations,
    scenarios: parts.scenarios,
    scenarios_ok: parts.scenarios_ok,
    save_failure_probe_ok: parts.save_failure_probe_ok,
    save_failure_probe: saveProbe,
    isolation_residual_visibility: ISOLATION_RESIDUAL_NOTE,
    ok: parts.ok,
  };

  writeFileSync(path.join(outDir, "observations.json"), `${JSON.stringify(observations, null, 2)}\n`);
  writeFileSync(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

function runScenario(
  spec: ScenarioSpec,
  ctx: SpikeContext,
  seeds: Record<string, { seedDir: string; head: string }>,
  workspaceDir: string,
  fixtureBins: Map<string, string>,
): ScenarioObservation {
  const seed = seeds[spec.seed];
  if (seed === undefined) throw new Error(`unknown seed ${spec.seed}`);
  const binDir = fixtureBins.get(spec.name);
  if (binDir === undefined) throw new Error(`no fixture runtime materialized for ${spec.name}`);

  const args = ["run", spec.name, "--seed-repo", seed.seedDir, "--json"];
  const outcome: YuureiRunOutcome = invokeYuurei(path.join(ctx.outDir, "project"), args, {
    extraPath: binDir,
    env: scenarioEnvironment(spec),
    timeoutMs: Math.max((spec.timeoutMs ?? 0) + 120_000, 300_000),
  });

  const runDir = outcome.runDir;
  const trace = runDir === undefined ? null : (readJsonFile<TraceLike>(path.join(runDir, "trace.json")) ?? null);
  const artifactsJson = runDir === undefined ? undefined : readJsonFile<unknown>(path.join(runDir, "artifacts.json"));
  const artifacts = (
    artifactsJson !== null &&
    typeof artifactsJson === "object" &&
    Array.isArray((artifactsJson as { artifacts?: unknown }).artifacts)
      ? (artifactsJson as { artifacts: { path?: unknown; truncated?: unknown }[] }).artifacts
      : []
  ).filter(
    (entry): entry is { path: string; truncated?: unknown } =>
      entry !== null && typeof entry === "object" && typeof entry.path === "string",
  );
  const changesPath = runDir === undefined ? null : path.join(runDir, "changes.json");
  const changesExists = changesPath !== null && existsSync(changesPath);
  const changesJson = changesExists ? readJsonFile<unknown>(changesPath) : undefined;
  const changesField: ScenarioObservation["changes"] =
    runDir === undefined || trace === null
      ? null
      : !changesExists
        ? "absent"
        : isChangesManifest(changesJson)
          ? { added: changesJson.added.length, modified: changesJson.modified.length, deleted: changesJson.deleted.length }
          : "malformed";

  const obs: ScenarioObservation = {
    scenario: spec.name,
    runtime: spec.runtime,
    isolation: trace?.isolation?.strategy ?? null,
    run_id: outcome.runId ?? null,
    cli_exit: outcome.cliExit,
    trace,
    changes: changesField,
    artifact_flags: artifacts.map((a) => ({ path: a.path, truncated: a.truncated === true })),
    reconstruction: null,
    tree_differences: [],
    grade: null,
    assertions: [],
    notes: [],
  };
  if (outcome.runId === undefined) {
    obs.notes.push(`no run dir created; yuurei stderr: ${outcome.stderr.trim().split("\n")[0] ?? ""}`);
  }

  if (runDir !== undefined && existsSync(path.join(runDir, "baseline-manifest.json"))) {
    const submissionDir = path.join(ctx.outDir, "submissions", spec.name);
    const reconstruction = reconstructSubmission({
      runDir,
      seedDir: seed.seedDir,
      baselineRef: seed.head,
      outDir: submissionDir,
    });
    obs.reconstruction = reconstruction;

    if (reconstruction.status === "reconstructed" && spec.expected !== null && spec.expected !== undefined) {
      const expectedDir = path.join(ctx.outDir, "expected", spec.name);
      rmSync(expectedDir, { recursive: true, force: true });
      copySeedTree(workspaceDir, expectedDir);
      if (spec.expected === "apply") applyMutations(expectedDir, spec.directives);
      if (spec.seed === "npmrc") {
        writeFileSync(path.join(expectedDir, ".npmrc"), `cache=${ctx.cacheDir}\noffline=true\naudit=false\nfund=false\nignore-scripts=true\n`);
      }
      obs.tree_differences = diffTrees(expectedDir, reconstruction.dir);
    }

    if (spec.grade !== null && spec.grade !== undefined && reconstruction.status === "reconstructed") {
      const report = gradeWorkspace(ctx.slug, reconstruction.dir, {
        root: ctx.root,
        out: path.join(ctx.outDir, "grades"),
        label: spec.name,
      });
      obs.grade = {
        outcome: report.outcome,
        failed_invariants: report.invariants.filter((i) => !i.passed).map((i) => i.id),
        report_path: report.report_path,
      };
    }
  } else if (spec.expectReconstruction === "incomplete") {
    obs.reconstruction = { status: "incomplete", reason: "no baseline-manifest.json" };
  }

  if (runDir !== undefined) {
    const resultTxt = readTextFile(path.join(runDir, "result.txt"));
    if (resultTxt !== undefined) obs.notes.push(`result: ${resultTxt}`);
  }

  obs.assertions = [
    ...baseAssertions(obs),
    assert(
      "reconstruction-status",
      obs.reconstruction?.status === spec.expectReconstruction,
      `expected ${spec.expectReconstruction}, got ${obs.reconstruction?.status ?? "none"}${obs.reconstruction?.status === "incomplete" ? `: ${obs.reconstruction.reason}` : ""}`,
    ),
    // The matrix claims every default scenario runs at level1 and that the
    // level0 scenario records level0 — a regression in yuurei's default, in a
    // scenario's declared isolation, or in verification must fail the spike.
    isolationStrategyAssertion(spec, obs),
    assert("isolation-verified", obs.trace?.isolation?.verified === true, `verified ${obs.trace?.isolation?.verified}`),
    // Every scenario that composes an expected tree must prove the
    // reconstruction matched it — tree_differences recorded but never
    // asserted would let a reconstruction regression pass silently.
    ...(spec.expected !== null && spec.expected !== undefined
      ? [
          assert(
            "byte-exact-submission",
            obs.reconstruction?.status === "reconstructed" && obs.tree_differences.length === 0,
            `${obs.tree_differences.length} tree difference(s)${obs.tree_differences.length > 0 ? `: ${obs.tree_differences.map((d) => `${d.kind} ${d.path}`).join(", ")}` : ""}`,
          ),
        ]
      : []),
    ...spec.check(obs, ctx),
  ];
  return obs;
}

interface RunsDirDiagnostic {
  ok: boolean;
  path: string | null;
}

/**
 * True only when the EACCES/permission-denied diagnostic names a path inside
 * the runs directory (the run-id mkdir). An unrelated permission error on
 * stderr must not satisfy the probe.
 */
export function runsDirDiagnostic(stderr: string, runsDir: string): RunsDirDiagnostic {
  const roots = new Set([runsDir]);
  try {
    roots.add(realpathSync(runsDir));
  } catch {
    // The probe creates the directory; a failed realpath leaves the literal path.
  }
  const isWithinRuns = (candidate: string): boolean =>
    [...roots].some((root) => candidate === root || candidate.startsWith(`${root}${path.sep}`));

  let diagnosticPath: string | null = null;
  let ok = false;
  for (const line of stderr.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    let message = line;
    try {
      const parsed: unknown = JSON.parse(line);
      if (parsed !== null && typeof parsed === "object" && typeof (parsed as { message?: unknown }).message === "string") {
        message = (parsed as { message: string }).message;
      }
    } catch {
      // A non-JSON line is inspected as-is.
    }
    if (!/EACCES|permission denied/i.test(message)) continue;
    // Only a named mkdir target counts. A message that merely mentions the
    // runs directory (or a sibling such as `<runs>-backup`) has no target to
    // verify, so it must fail closed rather than pass on a substring match.
    const match = /mkdir\s+['"]([^'"]+)['"]/i.exec(message);
    if (match?.[1] !== undefined) {
      const candidate = match[1];
      if (isWithinRuns(candidate)) {
        diagnosticPath = candidate;
        ok = true;
      } else if (diagnosticPath === null) {
        diagnosticPath = candidate;
      }
    }
  }
  return { ok, path: diagnosticPath };
}

function runSaveFailureProbe(ctx: SpikeContext, fixtureBin: string): Record<string, unknown> {
  const runsDir = path.join(ctx.outDir, "project", ".yuurei", "runs");
  mkdirSync(runsDir, { recursive: true });
  chmodSync(runsDir, 0o555);
  try {
    const outcome = invokeYuurei(path.join(ctx.outDir, "project"), ["run", "fail-claude", "--seed-repo", path.join(ctx.outDir, "seed"), "--json"], {
      extraPath: fixtureBin,
      timeoutMs: 120_000,
    });
    // The documented behavior is exit 5 (runtime/record failure) with an
    // EACCES diagnostic for the runs-dir mkdir, and no consumable run record.
    // Anything else (missing yuurei, a different exit, a stray run dir) fails.
    const eacces = /EACCES|permission denied/.test(outcome.stderr);
    const diagnostic = runsDirDiagnostic(outcome.stderr, runsDir);
    return {
      cli_exit: outcome.cliExit,
      // createdRunIds, not runId: the probe must catch a save failure that
      // leaves several run dirs (runId is only set when exactly one appears).
      run_dir_created: outcome.createdRunIds.length > 0,
      stderr_first_line: outcome.stderr.trim().split("\n")[0] ?? "",
      stdout_first_line: outcome.stdout.trim().split("\n")[0] ?? "",
      eacces_diagnostic: eacces,
      runs_dir_diagnostic: diagnostic.ok,
      diagnostic_path: diagnostic.path,
      ok: outcome.cliExit === 5 && outcome.createdRunIds.length === 0 && diagnostic.ok,
    };
  } finally {
    chmodSync(runsDir, 0o755);
  }
}
