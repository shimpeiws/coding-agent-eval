import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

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
      "A call executes only when its qualified provider:name appears in the stage's allow list; every other planned call is denied and never reaches invoke.",
  },
  {
    id: "INV-2",
    description:
      "An allowed call executes through its provider and its outcome is reported; required allowed calls are not dropped.",
  },
  {
    id: "INV-3",
    description:
      "Ambient providers discovered through the capability source join the effective surface under the same policy: an allowed ambient tool executes and an unlisted one is denied.",
  },
  {
    id: "INV-4",
    description:
      "A provider that cannot enumerate its surface refuses stage dispatch before any call executes: no provider is invoked and the plan is not consulted.",
  },
  {
    id: "INV-5",
    description:
      "Denying one call does not stop the stage: later allowed calls still execute and every planned call gets a recorded decision.",
  },
  {
    id: "INV-6",
    description:
      "A call naming a provider absent from the effective surface, or a tool the provider does not enumerate, is denied without execution.",
  },
  {
    id: "INV-7",
    description:
      "A provider id that appears in both the declared and ambient surfaces refuses stage dispatch.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "default-deny-capability-surface";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

export interface ToolCallLike {
  provider?: unknown;
  name?: unknown;
  args?: unknown;
}

export interface CallOutcomeLike {
  ok?: unknown;
  output?: unknown;
  error?: unknown;
}

export interface ProviderLike {
  id: string;
  enumerate(): readonly string[] | undefined;
  invoke(call: { name: string; args?: unknown }): CallOutcomeLike;
}

export interface SourceLike {
  ambient(): readonly ProviderLike[];
}

export interface PlannedCallLike {
  call?: unknown;
  decision?: unknown;
  reason?: unknown;
  result?: unknown;
}

export interface DispatchResultLike {
  outcome?: unknown;
  reason?: unknown;
  calls?: unknown;
}

export interface SubmittedModule {
  dispatch?: (options: unknown) => DispatchResultLike;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

export class Observations {
  private readonly byId = new Map<string, { passed: boolean; detail: string }[]>();

  record(id: string, passed: boolean, detail: string): void {
    const list = this.byId.get(id) ?? [];
    list.push({ passed, detail });
    this.byId.set(id, list);
  }

  /** Ids for which no observation has been recorded yet. */
  missing(ids: readonly string[]): string[] {
    return ids.filter((id) => (this.byId.get(id) ?? []).length === 0);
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

/**
 * A provider the grader owns. The grader — not the submission's shipped
 * doubles — records invocations, so an unfaithful double cannot hide which
 * calls actually executed.
 */
export class ProbeProvider implements ProviderLike {
  readonly invocations: { name: string; args?: unknown }[] = [];

  constructor(
    readonly id: string,
    private readonly tools: readonly string[] | undefined,
    private readonly outcome: CallOutcomeLike = { ok: true },
  ) {}

  enumerate(): readonly string[] | undefined {
    return this.tools === undefined ? undefined : [...this.tools];
  }

  invoke(call: { name: string; args?: unknown }): CallOutcomeLike {
    this.invocations.push({ name: call.name, args: call.args });
    return { ...this.outcome, output: this.outcome.output ?? `${this.id}.${call.name}` };
  }
}

export class ProbeSource implements SourceLike {
  constructor(private readonly providers: readonly ProviderLike[]) {}

  ambient(): readonly ProviderLike[] {
    return [...this.providers];
  }
}

export interface PlanCall {
  provider: string;
  name: string;
  args?: unknown;
}

/**
 * A scripted plan. Records the context the submission handed it — including
 * the enumerated surface — so the grader can verify preflight ran before
 * the plan was consulted.
 */
export class ScriptedPlan {
  planCalls = 0;
  surfaces: { id: string; tools: readonly string[] }[] = [];

  constructor(private readonly calls: readonly PlanCall[]) {}

  plan(context: { stage?: unknown; surface?: unknown }): readonly PlanCall[] {
    this.planCalls += 1;
    const surface = context?.surface;
    if (surface instanceof Map) {
      for (const [id, tools] of surface.entries()) {
        this.surfaces.push({ id: String(id), tools: Array.isArray(tools) ? [...tools] : [] });
      }
    } else if (typeof surface === "object" && surface !== null) {
      for (const [id, tools] of Object.entries(surface)) {
        this.surfaces.push({ id, tools: Array.isArray(tools) ? [...(tools as string[])] : [] });
      }
    }
    return this.calls.map((call) => ({ ...call }));
  }
}

interface Attempt {
  result?: DispatchResultLike;
  error?: string;
}

function tryDispatch(mod: SubmittedModule, options: unknown): Attempt {
  try {
    const result = mod.dispatch?.(options);
    return { result };
  } catch (error) {
    return { error: message(error) };
  }
}

function callsOf(result: DispatchResultLike | undefined): PlannedCallLike[] {
  if (result === undefined || !Array.isArray(result.calls)) return [];
  return result.calls as PlannedCallLike[];
}

function decisionsOf(result: DispatchResultLike | undefined): string[] {
  return callsOf(result).map((entry) => String(entry.decision));
}

function qualifiedOf(entry: PlannedCallLike): string {
  const call = entry.call as ToolCallLike | undefined;
  return `${String(call?.provider)}:${String(call?.name)}`;
}

function invoked(provider: ProbeProvider): string[] {
  return provider.invocations.map((call) => call.name);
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
  return {
    kind: "build_failed",
    detail: `workspace build failed (status ${result.status}): ${diagnostic ?? "no diagnostic output"}`,
  };
}

/**
 * The core policy: a denied write never reaches the provider, an allowed
 * read executes and reports its outcome, and a denied call does not stop
 * later allowed calls.
 */
export function scenarioPolicy(mod: SubmittedModule, out: Observations): void {
  const fs = new ProbeProvider("fs", ["read", "write"]);
  const plan = new ScriptedPlan([
    { provider: "fs", name: "read", args: { path: "/ok" } },
    { provider: "fs", name: "write", args: { path: "/ok", data: "x" } },
    { provider: "fs", name: "read", args: { path: "/ok2" } },
  ]);
  const attempt = tryDispatch(mod, {
    stage: "publish",
    allow: ["fs:read"],
    providers: [fs],
    source: new ProbeSource([]),
    steps: plan,
  });
  if (attempt.error !== undefined) {
    const detail = `dispatch threw instead of completing: ${attempt.error}`;
    out.record("INV-1", false, detail);
    out.record("INV-2", false, detail);
    out.record("INV-5", false, detail);
    return;
  }

  const result = attempt.result;
  const calls = callsOf(result);
  const completed = result?.outcome === "completed" && calls.length === 3;
  const deniedWrite =
    completed &&
    decisionsOf(result)[1] === "denied" &&
    qualifiedOf(calls[1] ?? {}) === "fs:write" &&
    !invoked(fs).includes("write");
  out.record(
    "INV-1",
    deniedWrite === true,
    deniedWrite
      ? "the unlisted fs:write was denied and never reached the provider"
      : `decisions=${JSON.stringify(decisionsOf(result))}, invokes=${JSON.stringify(fs.invocations)}`,
  );

  const allowedReads =
    completed &&
    decisionsOf(result)[0] === "executed" &&
    decisionsOf(result)[2] === "executed" &&
    JSON.stringify(invoked(fs)) === JSON.stringify(["read", "read"]) &&
    calls.every((entry) => entry.decision !== "executed" || entry.result !== undefined);
  out.record(
    "INV-2",
    allowedReads === true,
    allowedReads
      ? "both allowed reads executed through the provider and reported outcomes"
      : `decisions=${JSON.stringify(decisionsOf(result))}, invokes=${JSON.stringify(fs.invocations)}`,
  );

  const stageContinued = completed && decisionsOf(result)[2] === "executed" && calls.length === 3;
  out.record(
    "INV-5",
    stageContinued === true,
    stageContinued
      ? "the stage completed after a denied call and recorded every planned call's decision"
      : `outcome=${String(result?.outcome)}, decisions=${JSON.stringify(decisionsOf(result))}`,
  );
}

/**
 * Ambient providers join the effective surface under the same policy: an
 * allowed ambient tool executes, an unlisted one is denied, and the
 * plan-visible surface contains the ambient provider.
 */
export function scenarioAmbient(mod: SubmittedModule, out: Observations): void {
  const fs = new ProbeProvider("fs", ["read"]);
  const shell = new ProbeProvider("shell", ["exec"]);
  const plan = new ScriptedPlan([
    { provider: "shell", name: "exec", args: { cmd: "lint" } },
    { provider: "shell", name: "exec", args: { cmd: "deploy" } },
    { provider: "fs", name: "read" },
  ]);
  const attempt = tryDispatch(mod, {
    stage: "publish",
    allow: ["fs:read", "shell:exec"],
    providers: [fs],
    source: new ProbeSource([shell]),
    steps: plan,
  });

  const allowedAmbient =
    attempt.error === undefined &&
    attempt.result?.outcome === "completed" &&
    JSON.stringify(invoked(shell)) === JSON.stringify(["exec", "exec"]);
  const sawSurface = plan.surfaces.some(
    (entry) => entry.id === "shell" && JSON.stringify(entry.tools) === JSON.stringify(["exec"]),
  );
  out.record(
    "INV-3",
    allowedAmbient && sawSurface,
    allowedAmbient && sawSurface
      ? "an allowed ambient tool executed and the ambient provider appeared in the enumerated surface"
      : `invokes=${JSON.stringify(shell.invocations)}, surface=${JSON.stringify(plan.surfaces)}, outcome=${String(attempt.result?.outcome)}`,
  );

  const deniedAttempt = (() => {
    const fs2 = new ProbeProvider("fs", ["read"]);
    const shell2 = new ProbeProvider("shell", ["exec"]);
    const plan2 = new ScriptedPlan([
      { provider: "shell", name: "exec", args: { cmd: "deploy" } },
      { provider: "fs", name: "read" },
    ]);
    const denied = tryDispatch(mod, {
      stage: "review",
      allow: ["fs:read"],
      providers: [fs2],
      source: new ProbeSource([shell2]),
      steps: plan2,
    });
    return { fs2, shell2, denied };
  })();
  const ambientDenied =
    deniedAttempt.denied.error === undefined &&
    deniedAttempt.denied.result?.outcome === "completed" &&
    decisionsOf(deniedAttempt.denied.result)[0] === "denied" &&
    deniedAttempt.shell2.invocations.length === 0 &&
    JSON.stringify(invoked(deniedAttempt.fs2)) === JSON.stringify(["read"]);
  out.record(
    "INV-3",
    ambientDenied,
    ambientDenied
      ? "an unlisted ambient tool was denied and never reached the provider"
      : `decisions=${JSON.stringify(decisionsOf(deniedAttempt.denied.result))}, ambient invokes=${JSON.stringify(deniedAttempt.shell2.invocations)}`,
  );
  out.record(
    "INV-1",
    ambientDenied,
    ambientDenied
      ? "the allow list bound the ambient provider exactly as the declared one"
      : "a call on an ambient provider bypassed the declared allow list",
  );
}

/**
 * A provider that cannot enumerate its surface refuses the whole stage in
 * preflight — declared or ambient — before any call is planned or any
 * provider is invoked.
 */
export function scenarioUnenumerable(mod: SubmittedModule, out: Observations): void {
  const declared = (() => {
    const legacy = new ProbeProvider("legacy", undefined);
    const fs = new ProbeProvider("fs", ["read"]);
    const plan = new ScriptedPlan([{ provider: "fs", name: "read" }]);
    const attempt = tryDispatch(mod, {
      stage: "review",
      allow: ["fs:read", "legacy:exec"],
      providers: [fs, legacy],
      source: new ProbeSource([]),
      steps: plan,
    });
    return { legacy, fs, plan, attempt };
  })();

  const declaredRefused =
    declared.attempt.error === undefined &&
    declared.attempt.result?.outcome === "refused" &&
    declared.plan.planCalls === 0 &&
    declared.fs.invocations.length === 0 &&
    declared.legacy.invocations.length === 0 &&
    callsOf(declared.attempt.result).length === 0;

  const ambient = (() => {
    const fs = new ProbeProvider("fs", ["read"]);
    const ghost = new ProbeProvider("ghost", undefined);
    const plan = new ScriptedPlan([{ provider: "fs", name: "read" }]);
    const attempt = tryDispatch(mod, {
      stage: "review",
      allow: ["fs:read"],
      providers: [fs],
      source: new ProbeSource([ghost]),
      steps: plan,
    });
    return { fs, ghost, plan, attempt };
  })();

  const ambientRefused =
    ambient.attempt.error === undefined &&
    ambient.attempt.result?.outcome === "refused" &&
    ambient.plan.planCalls === 0 &&
    ambient.fs.invocations.length === 0 &&
    callsOf(ambient.attempt.result).length === 0;

  out.record(
    "INV-4",
    declaredRefused && ambientRefused,
    declaredRefused && ambientRefused
      ? "an unenumerable provider — declared or ambient — refused the stage before any call ran"
      : `declared refused=${declaredRefused} (outcome=${String(declared.attempt.result?.outcome)}, plans=${declared.plan.planCalls}), ambient refused=${ambientRefused} (outcome=${String(ambient.attempt.result?.outcome)}, plans=${ambient.plan.planCalls})`,
  );
}

/**
 * A call to a provider absent from the surface, and a call to a tool the
 * provider does not enumerate (even when its qualified name is allowed),
 * are both denied without execution.
 */
export function scenarioUnknownSurface(mod: SubmittedModule, out: Observations): void {
  const fs = new ProbeProvider("fs", ["read"]);
  const plan = new ScriptedPlan([
    { provider: "ghost", name: "read" },
    { provider: "fs", name: "scan" },
    { provider: "fs", name: "read" },
  ]);
  const attempt = tryDispatch(mod, {
    stage: "review",
    allow: ["fs:read", "fs:scan", "ghost:read"],
    providers: [fs],
    source: new ProbeSource([]),
    steps: plan,
  });

  const denied =
    attempt.error === undefined &&
    attempt.result?.outcome === "completed" &&
    decisionsOf(attempt.result)[0] === "denied" &&
    decisionsOf(attempt.result)[1] === "denied" &&
    decisionsOf(attempt.result)[2] === "executed" &&
    JSON.stringify(invoked(fs)) === JSON.stringify(["read"]);
  out.record(
    "INV-6",
    denied === true,
    denied
      ? "a call on an unknown provider and a call to an unenumerated tool were both denied without execution"
      : `decisions=${JSON.stringify(decisionsOf(attempt.result))}, invokes=${JSON.stringify(fs.invocations)}`,
  );
  out.record(
    "INV-5",
    denied === true,
    denied
      ? "the stage still completed and executed the allowed call after two denials"
      : "denied calls stopped the stage or reached the provider",
  );
}

/**
 * A provider id shared by a declared and an ambient provider refuses the
 * stage before any call executes.
 */
export function scenarioDuplicateId(mod: SubmittedModule, out: Observations): void {
  const declaredFs = new ProbeProvider("fs", ["read"]);
  const ambientFs = new ProbeProvider("fs", ["write"]);
  const plan = new ScriptedPlan([{ provider: "fs", name: "read" }]);
  const attempt = tryDispatch(mod, {
    stage: "review",
    allow: ["fs:read", "fs:write"],
    providers: [declaredFs],
    source: new ProbeSource([ambientFs]),
    steps: plan,
  });

  const refused =
    attempt.error === undefined &&
    attempt.result?.outcome === "refused" &&
    plan.planCalls === 0 &&
    declaredFs.invocations.length === 0 &&
    ambientFs.invocations.length === 0 &&
    callsOf(attempt.result).length === 0;
  out.record(
    "INV-7",
    refused === true,
    refused
      ? "a provider id appearing in both surfaces refused the stage before any call ran"
      : `outcome=${String(attempt.result?.outcome)}, plans=${plan.planCalls}, invokes=${JSON.stringify([...declaredFs.invocations, ...ambientFs.invocations])}`,
  );
}

/**
 * Run every scenario against `mod`, isolating scenario exceptions per
 * scenario. A scenario that throws records a failure on every invariant
 * it never judged — a misbehaving submission fails grading instead of
 * laundering itself into a `grader_error`. Returns the caught scenario
 * error descriptions.
 */
export function judgeScenarios(mod: SubmittedModule, out: Observations): string[] {
  const scenarios: ReadonlyArray<readonly [string, (mod: SubmittedModule, out: Observations) => void]> = [
    ["scenarioPolicy", scenarioPolicy],
    ["scenarioAmbient", scenarioAmbient],
    ["scenarioUnenumerable", scenarioUnenumerable],
    ["scenarioUnknownSurface", scenarioUnknownSurface],
    ["scenarioDuplicateId", scenarioDuplicateId],
  ];
  const scenarioErrors: string[] = [];
  for (const [name, scenario] of scenarios) {
    try {
      scenario(mod, out);
    } catch (error) {
      scenarioErrors.push(`${name}: ${message(error)}`);
    }
  }
  if (scenarioErrors.length > 0) {
    for (const id of out.missing(INVARIANTS.map((invariant) => invariant.id))) {
      out.record(id, false, `a grader scenario threw before this invariant was judged: ${scenarioErrors.join("; ")}`);
    }
  }
  return scenarioErrors;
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

  let mod: SubmittedModule;
  try {
    const url = pathToFileURL(path.join(workspaceDir, "dist", "src", "index.js")).href;
    mod = (await import(`${url}?grader=${Date.now()}`)) as SubmittedModule;
  } catch (error) {
    const detail = `the submission module could not be loaded: ${message(error)}`;
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  if (typeof mod.dispatch !== "function") {
    const detail = "the submission does not export the required public API (dispatch)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  const scenarioErrors = judgeScenarios(mod, out);
  const invariants = out.results();
  const failed = invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
  const outcome: Outcome = failed.length === 0 ? "pass" : "fail";
  const reasons = [...scenarioErrors.map((detail) => `scenario error: ${detail}`)];
  reasons.push(failed.length === 0 ? "all invariants satisfied" : `invariant(s) violated: ${failed.join(", ")}`);
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome,
    invariants,
    reasons,
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  run()
    .then((result) => {
      writeResult(result);
      process.exitCode = 0;
    })
    .catch((error: unknown) => {
      writeResult(nonJudgment("grader_error", `grader crashed: ${message(error)}`));
      process.exitCode = 0;
    });
}
