import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadCase } from "../../scripts/lib/case-manifest.js";
import { installProblems, run } from "../../scripts/lib/exec.js";
import { caseDir, repoRoot } from "../../scripts/lib/paths.js";
import {
  AMBIENT_CACHE,
  CREDENTIAL_BRIDGES,
  CREDENTIAL_BRIDGE_RUNTIME,
  TRIAL_RUNTIMES,
  type CredentialBridge,
  type TrialRuntime,
} from "./trial-config.js";
import { treeDigest, YUUREI_PIN, ISOLATION_RESIDUAL_NOTE } from "./trial.js";
import { scanWorkspace } from "../../scripts/lib/isolation.js";

/**
 * The frozen exploratory pilot: four cases × two frontier configurations ×
 * three fresh trials = 24 slots. The case set is fixed by the protocol, not
 * configurable — a config naming a different set is a different experiment.
 */
export const PILOT_CASES = [
  "completed-run-adoption",
  "durable-review-state",
  "bound-verification-profile",
  "publication-evidence-recovery",
] as const;

export const PILOT_AGENT_TIMEOUT_MS = 1_800_000; // 30 minutes per slot.

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const NAME_SHAPE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const HTTPS_URL = /^https:\/\//;

export interface ReasoningSettings {
  /** Settable effort knob; null = the public run definition exposes none. */
  effort: string | null;
  notes: string;
}

export interface TokenLimits {
  max_output_tokens: number | null;
  notes: string;
}

export interface ExperimentArm {
  /** Stable configuration id used in slot ids (e.g. "frontier-a"). */
  id: string;
  runtime: TrialRuntime;
  /** Declared provider endpoint — recorded, never probed for paid calls. */
  provider_endpoint: string;
  /** Exact model id/snapshot — required; "latest"-style floating ids are rejected. */
  model: string;
  /** Reasoning settings as declared; null means the runtime default applies. */
  reasoning: ReasoningSettings | null;
  /** Output/token bounds as declared; null means runtime/provider defaults. */
  token_limits: TokenLimits | null;
  /** Permission/tooling policy handed to the runtime (declared policy). */
  permissions: { policy: string; tools: string[] | null; notes: string } | null;
  /** Network policy inside the cell — yuurei cells share the host network. */
  network: "host";
  /** Every slot gets a fresh session: fresh project, seed, and cell. */
  clean_session: true;
  /** Credential env var *names* bridged into the yuurei invocation. */
  forward_env: string[];
  /**
   * Optional yuurei auth-file bridge — the auth mechanism for runtimes
   * logged in interactively (e.g. a ChatGPT codex login) instead of an API
   * key. `null` means env-name bridging only.
   */
  credential_bridge: CredentialBridge | null;
  notes: string | null;
}

export interface ExperimentConfig {
  schema_version: 1;
  name: string;
  cases: string[];
  repetitions: number;
  /** Serial execution only — the pilot never runs two slots at once. */
  concurrency: 1;
  /** Automatic retries are forbidden: an invalid attempt is journaled, not rerun. */
  retries: 0;
  agent_timeout_ms: number;
  collect_timeout_ms: number;
  /**
   * Declared slot count: `cases × configurations × repetitions` must equal
   * this. Making the count explicit turns a dropped slot into a validation
   * error instead of a silent omission.
   */
  expected_slots: number;
  /** Offline dependency bootstrap route inside the cell. */
  npm_cache: string;
  isolation: "level0" | "level1";
  /** The yuurei release the protocol is proven against. */
  yuurei_version: string;
  /**
   * Local, gitignored retention for trial evidence and the journal.
   * `required_free_bytes` is the disk headroom preflight demands beneath it.
   */
  retention: { dir: string; required_free_bytes: number };
  configurations: ExperimentArm[];
}

const CONFIG_KEYS = new Set([
  "schema_version",
  "name",
  "cases",
  "repetitions",
  "concurrency",
  "retries",
  "agent_timeout_ms",
  "collect_timeout_ms",
  "expected_slots",
  "npm_cache",
  "isolation",
  "yuurei_version",
  "retention",
  "configurations",
]);

const ARM_KEYS = new Set([
  "id",
  "runtime",
  "provider_endpoint",
  "model",
  "reasoning",
  "token_limits",
  "permissions",
  "network",
  "clean_session",
  "forward_env",
  "credential_bridge",
  "notes",
]);

// Nested objects are fail-closed on unknown keys exactly like the
// top-level/arm level — a typo must surface instead of being silently
// ignored (#38 review).
const REASONING_KEYS = new Set(["effort", "notes"]);
const TOKEN_LIMIT_KEYS = new Set(["max_output_tokens", "notes"]);
const PERMISSION_KEYS = new Set(["policy", "tools", "notes"]);
const RETENTION_KEYS = new Set(["dir", "required_free_bytes"]);

function failUnknownKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  label: string,
  fail: (message: string) => void,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(`unknown field "${label}.${key}"`);
  }
}

export class ExperimentError extends Error {
  constructor(
    public readonly kind: "usage_error" | "config_error" | "plan_error" | "preflight_blocked",
    message: string,
  ) {
    super(message);
    this.name = "ExperimentError";
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateArm(value: unknown, source: string, errors: string[]): ExperimentArm | undefined {
  // `errors` is shared across the whole config — only errors this arm itself
  // produced may decide its validity, so an earlier config-level or prior-arm
  // failure cannot silently drop an otherwise valid arm.
  const errorsBefore = errors.length;
  const fail = (message: string): void => {
    errors.push(`${source}: ${message}`);
  };
  if (!isPlainObject(value)) {
    fail("configuration must be an object");
    return undefined;
  }
  for (const key of Object.keys(value)) {
    if (!ARM_KEYS.has(key)) fail(`unknown field "${key}"`);
  }
  const id = value["id"];
  if (typeof id !== "string" || !NAME_SHAPE.test(id)) fail(`"id" must match ${NAME_SHAPE}`);

  const runtime = value["runtime"];
  if (!TRIAL_RUNTIMES.includes(runtime as TrialRuntime)) {
    fail(`"runtime" must be one of ${TRIAL_RUNTIMES.join(", ")}`);
  }

  const endpoint = value["provider_endpoint"];
  if (typeof endpoint !== "string" || !HTTPS_URL.test(endpoint)) {
    fail(`"provider_endpoint" must be an https URL`);
  }

  // The model must be a pinned id/snapshot, never a floating alias — "latest"
  // would silently rebind the experiment to whatever the provider serves.
  const model = value["model"];
  if (typeof model !== "string" || model.length === 0) {
    fail(`"model" must be an explicit model id/snapshot`);
  } else if (/(^|[:-])latest$/i.test(model) || model === "default") {
    fail(`"model" is a floating alias ("${model}"); pin an exact id/snapshot`);
  }

  const reasoning = value["reasoning"] ?? null;
  if (reasoning !== null) {
    if (!isPlainObject(reasoning)) {
      fail(`"reasoning" must be {effort, notes} or null`);
    } else {
      failUnknownKeys(reasoning, REASONING_KEYS, "reasoning", fail);
      if (!(reasoning["effort"] === null || typeof reasoning["effort"] === "string")) {
        fail(`"reasoning.effort" must be a string or null`);
      }
      if (typeof reasoning["notes"] !== "string") fail(`"reasoning.notes" must be a string`);
    }
  }

  const tokenLimits = value["token_limits"] ?? null;
  if (tokenLimits !== null) {
    if (!isPlainObject(tokenLimits)) {
      fail(`"token_limits" must be {max_output_tokens, notes} or null`);
    } else {
      failUnknownKeys(tokenLimits, TOKEN_LIMIT_KEYS, "token_limits", fail);
      const cap = tokenLimits["max_output_tokens"];
      if (!(cap === null || (typeof cap === "number" && Number.isInteger(cap) && cap > 0))) {
        fail(`"token_limits.max_output_tokens" must be a positive integer or null`);
      }
      if (typeof tokenLimits["notes"] !== "string") fail(`"token_limits.notes" must be a string`);
    }
  }

  const permissions = value["permissions"] ?? null;
  if (permissions !== null) {
    if (!isPlainObject(permissions)) {
      fail(`"permissions" must be {policy, tools, notes} or null`);
    } else {
      failUnknownKeys(permissions, PERMISSION_KEYS, "permissions", fail);
      if (typeof permissions["policy"] !== "string") fail(`"permissions.policy" must be a string`);
      const tools = permissions["tools"];
      if (!(tools === null || (Array.isArray(tools) && tools.every((t) => typeof t === "string")))) {
        fail(`"permissions.tools" must be a string array or null`);
      }
      if (typeof permissions["notes"] !== "string") fail(`"permissions.notes" must be a string`);
    }
  }

  if (value["network"] !== "host") {
    fail(`"network" must be "host" — a yuurei cell shares the host network at level0/level1`);
  }
  if (value["clean_session"] !== true) {
    fail(`"clean_session" must be true — every slot gets a fresh session`);
  }

  const forwardEnv = value["forward_env"] ?? [];
  if (!Array.isArray(forwardEnv) || forwardEnv.some((v) => typeof v !== "string" || !ENV_NAME.test(v))) {
    fail(`"forward_env" must be an array of environment variable names`);
  }

  const credentialBridge = value["credential_bridge"] ?? null;
  if (credentialBridge !== null) {
    if (!CREDENTIAL_BRIDGES.includes(credentialBridge as CredentialBridge)) {
      fail(`"credential_bridge" must be one of ${CREDENTIAL_BRIDGES.join(", ")} or null`);
    } else if (CREDENTIAL_BRIDGE_RUNTIME[credentialBridge as CredentialBridge] !== runtime) {
      fail(
        `"credential_bridge" "${String(credentialBridge)}" only applies to runtime "${CREDENTIAL_BRIDGE_RUNTIME[credentialBridge as CredentialBridge]}"`,
      );
    }
  }

  const notes = value["notes"] ?? null;
  if (notes !== null && typeof notes !== "string") fail(`"notes" must be a string or null`);

  if (
    errors.length > errorsBefore ||
    typeof id !== "string" ||
    !TRIAL_RUNTIMES.includes(runtime as TrialRuntime) ||
    typeof endpoint !== "string" ||
    typeof model !== "string"
  ) {
    return undefined;
  }
  return {
    id,
    runtime: runtime as TrialRuntime,
    provider_endpoint: endpoint,
    model,
    reasoning: reasoning as ReasoningSettings | null,
    token_limits: tokenLimits as TokenLimits | null,
    permissions: permissions as ExperimentArm["permissions"],
    network: "host",
    clean_session: true,
    forward_env: forwardEnv as string[],
    credential_bridge: credentialBridge as CredentialBridge | null,
    notes: notes as string | null,
  };
}

/**
 * Validates an experiment config. Fail-closed like the trial config: unknown
 * fields, floating model ids, missing execution bounds, unconfigured models,
 * duplicate cases/arms, and an `expected_slots` mismatch are all errors.
 */
export function validateExperimentConfig(
  value: unknown,
  source: string,
): { ok: boolean; errors: string[]; config?: ExperimentConfig } {
  const errors: string[] = [];
  const fail = (message: string): void => {
    errors.push(`${source}: ${message}`);
  };
  if (!isPlainObject(value)) {
    return { ok: false, errors: [`${source}: config must be a JSON object`] };
  }
  for (const key of Object.keys(value)) {
    if (!CONFIG_KEYS.has(key)) fail(`unknown field "${key}"`);
  }
  if (value["schema_version"] !== 1) fail(`"schema_version" must be 1`);

  const name = value["name"];
  if (typeof name !== "string" || !NAME_SHAPE.test(name)) fail(`"name" must match ${NAME_SHAPE}`);

  const cases = value["cases"];
  if (!Array.isArray(cases) || cases.length === 0 || cases.some((c) => typeof c !== "string")) {
    fail(`"cases" must be a non-empty array of case slugs`);
  } else {
    const dupes = cases.filter((c, i) => cases.indexOf(c) !== i);
    if (dupes.length > 0) fail(`"cases" contains duplicates: ${dupes.join(", ")}`);
  }

  const repetitions = value["repetitions"];
  if (typeof repetitions !== "number" || !Number.isInteger(repetitions) || repetitions < 1) {
    fail(`"repetitions" must be a positive integer`);
  }

  if (value["concurrency"] !== 1) fail(`"concurrency" must be 1 (serial execution)`);
  if (value["retries"] !== 0) fail(`"retries" must be 0 (no automatic retry)`);

  const agentTimeout = value["agent_timeout_ms"];
  // Missing execution bounds are a hard failure — an unbounded slot could
  // run a paid agent forever.
  if (typeof agentTimeout !== "number" || !Number.isInteger(agentTimeout) || agentTimeout <= 0) {
    fail(`"agent_timeout_ms" must be a positive integer (a missing bound is not a bound)`);
  }
  const collectTimeout = value["collect_timeout_ms"];
  if (typeof collectTimeout !== "number" || !Number.isInteger(collectTimeout) || collectTimeout <= 0) {
    fail(`"collect_timeout_ms" must be a positive integer`);
  }

  const expectedSlots = value["expected_slots"];
  if (typeof expectedSlots !== "number" || !Number.isInteger(expectedSlots) || expectedSlots < 1) {
    fail(`"expected_slots" must be a positive integer`);
  }

  const npmCache = value["npm_cache"];
  if (typeof npmCache !== "string" || npmCache.length === 0) {
    fail(`"npm_cache" must be a non-empty path or "${AMBIENT_CACHE}"`);
  }

  const isolation = value["isolation"];
  if (isolation !== "level0" && isolation !== "level1") fail(`"isolation" must be level0 or level1`);

  if (value["yuurei_version"] !== YUUREI_PIN) {
    fail(`"yuurei_version" must be "${YUUREI_PIN}" (the pinned devDependency)`);
  }

  const retention = value["retention"];
  let retentionOut: ExperimentConfig["retention"] | undefined;
  if (!isPlainObject(retention)) {
    fail(`"retention" must be {dir, required_free_bytes}`);
  } else {
    failUnknownKeys(retention, RETENTION_KEYS, "retention", fail);
    const dir = retention["dir"];
    const required = retention["required_free_bytes"];
    if (typeof dir !== "string" || dir.length === 0 || path.isAbsolute(dir)) {
      fail(`"retention.dir" must be a non-empty repository-relative path`);
    } else {
      // Check the normalized path, not the raw text: "out/../x" would pass a
      // textual prefix test yet escape the gitignored tree once consumers
      // path.join it under the repo root.
      const normalized = path.normalize(dir);
      if (
        !normalized.startsWith(`out${path.sep}`) &&
        !normalized.startsWith(`scratch${path.sep}`)
      ) {
        // Evidence retention must live under a gitignored prefix — trial
        // output is private execution material, never repository content.
        fail(`"retention.dir" must live under a gitignored prefix (out/ or scratch/)`);
      }
    }
    if (typeof required !== "number" || !Number.isInteger(required) || required <= 0) {
      fail(`"retention.required_free_bytes" must be a positive integer`);
    }
    if (typeof dir === "string" && typeof required === "number") {
      retentionOut = { dir, required_free_bytes: required };
    }
  }

  const configurations = value["configurations"];
  const arms: ExperimentArm[] = [];
  if (!Array.isArray(configurations) || configurations.length === 0) {
    fail(`"configurations" must be a non-empty array`);
  } else {
    configurations.forEach((armValue, index) => {
      const arm = validateArm(armValue, `${source} configurations[${index}]`, errors);
      if (arm !== undefined) arms.push(arm);
    });
    const ids = arms.map((a) => a.id);
    const dupeIds = ids.filter((v, i) => ids.indexOf(v) !== i);
    if (dupeIds.length > 0) fail(`duplicate configuration ids: ${dupeIds.join(", ")}`);
  }

  if (
    Array.isArray(cases) &&
    Array.isArray(configurations) &&
    typeof repetitions === "number" &&
    typeof expectedSlots === "number"
  ) {
    const actual = cases.length * configurations.length * repetitions;
    if (actual !== expectedSlots) {
      fail(
        `"expected_slots" is ${expectedSlots} but cases (${cases.length}) × ` +
          `configurations (${configurations.length}) × repetitions (${repetitions}) = ${actual}`,
      );
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    errors,
    config: {
      schema_version: 1,
      name: name as string,
      cases: cases as string[],
      repetitions: repetitions as number,
      concurrency: 1,
      retries: 0,
      agent_timeout_ms: agentTimeout as number,
      collect_timeout_ms: collectTimeout as number,
      expected_slots: expectedSlots as number,
      npm_cache: npmCache as string,
      isolation: isolation as "level0" | "level1",
      yuurei_version: YUUREI_PIN,
      retention: retentionOut as ExperimentConfig["retention"],
      configurations: arms,
    },
  };
}

export interface LoadedExperimentConfig {
  config: ExperimentConfig;
  digest: string;
}

export function loadExperimentConfig(file: string): LoadedExperimentConfig {
  if (!existsSync(file)) throw new ExperimentError("config_error", `experiment config not found: ${file}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new ExperimentError("config_error", `${file} is not valid JSON: ${String(error)}`);
  }
  const result = validateExperimentConfig(parsed, file);
  if (!result.ok || result.config === undefined) {
    throw new ExperimentError("config_error", result.errors.join("\n"));
  }
  return {
    config: result.config,
    digest: `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`,
  };
}

// ---------------------------------------------------------------- plan ----

export interface PinnedCase {
  slug: string;
  /** sha256 tree digest over the whole `cases/<slug>` dir. */
  case_tree_digest: string;
  /** sha256 tree digest over `cases/<slug>/grader` — the grader version. */
  grader_tree_digest: string;
  task_sha256: string;
}

export interface PinnedArm {
  id: string;
  digest: string;
  runtime: TrialRuntime;
  model: string;
  provider_endpoint: string;
  /**
   * Declared fields the public `yuurei run` definition exposes no knob for —
   * recorded in the plan so they are never read as limits the run enforced.
   */
  unenforced: string[];
}

export interface PlanSlot {
  /** Stable id: `<experiment>/<case>/<arm>/r<rep>` — never reused. */
  slot_id: string;
  order: number;
  case: string;
  configuration: string;
  repetition: number;
}

export interface ExperimentPlan {
  schema_version: 1;
  name: string;
  config_digest: string;
  /** Deterministic digest over the plan body (no timestamps — regenerating pins the same plan). */
  plan_digest: string;
  execution: {
    order: "fixed";
    concurrency: 1;
    retries: 0;
    agent_timeout_ms: number;
    collect_timeout_ms: number;
    isolation: string;
    npm_cache: string;
    clean_session: true;
  };
  cases: PinnedCase[];
  configurations: PinnedArm[];
  slots: PlanSlot[];
  /**
   * Known confounds of the protocol — inter-arm differences when there
   * is more than one arm, ordering confounds for any serial execution —
   * recorded so a reader does not mistake them for a model effect.
   */
  confounds: string[];
  visibility_limitations: string;
}

function sha256Hex(content: Buffer | string): string {
  return createHash("sha256").update(content).digest("hex");
}

/** Deterministic serialization: object keys sorted recursively. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) as string;
}

/**
 * The fixed serial order: repetition-major, then case, then configuration.
 * The arms occupy different positions under this order (each case runs
 * arm-a immediately before arm-b), so slow environmental drift can
 * correlate with an arm — the plan records that confound explicitly.
 */
export function slotOrder(config: ExperimentConfig): { caseSlug: string; armId: string; rep: number }[] {
  const slots: { caseSlug: string; armId: string; rep: number }[] = [];
  for (let rep = 1; rep <= config.repetitions; rep += 1) {
    for (const caseSlug of config.cases) {
      for (const arm of config.configurations) {
        slots.push({ caseSlug, armId: arm.id, rep });
      }
    }
  }
  return slots;
}

export function slotId(experiment: string, caseSlug: string, armId: string, rep: number): string {
  return `${experiment}/${caseSlug}/${armId}/r${rep}`;
}

/** The digest a plan binds to an arm — consumers must use this same basis. */
export function armDigest(arm: ExperimentArm): string {
  return `sha256:${sha256Hex(canonicalJson(arm))}`;
}

/**
 * Generates the plan deterministically: identical inputs produce identical
 * bytes, so `plan --check` verifies the committed plan still matches the
 * config and the pinned case trees.
 */
export function generatePlan(config: ExperimentConfig, configDigest: string, root: string = repoRoot()): ExperimentPlan {
  const cases: PinnedCase[] = config.cases.map((slug) => {
    const dir = caseDir(slug, root);
    const manifest = loadCase(slug, root);
    return {
      slug,
      case_tree_digest: treeDigest(dir),
      grader_tree_digest: treeDigest(path.join(dir, manifest.graderDir)),
      task_sha256: `sha256:${sha256Hex(readFileSync(path.join(dir, "task.md")))}`,
    };
  });
  const arms: PinnedArm[] = config.configurations.map((arm) => ({
    id: arm.id,
    digest: armDigest(arm),
    runtime: arm.runtime,
    model: arm.model,
    provider_endpoint: arm.provider_endpoint,
    unenforced: unenforcedDeclarations(arm),
  }));
  const slots: PlanSlot[] = slotOrder(config).map((slot, order) => ({
    slot_id: slotId(config.name, slot.caseSlug, slot.armId, slot.rep),
    order,
    case: slot.caseSlug,
    configuration: slot.armId,
    repetition: slot.rep,
  }));
  if (slots.length !== config.expected_slots) {
    throw new ExperimentError(
      "plan_error",
      `slot count ${slots.length} does not match expected_slots ${config.expected_slots}`,
    );
  }
  const body = {
    schema_version: 1 as const,
    name: config.name,
    config_digest: configDigest,
    execution: {
      order: "fixed" as const,
      concurrency: 1 as const,
      retries: 0 as const,
      agent_timeout_ms: config.agent_timeout_ms,
      collect_timeout_ms: config.collect_timeout_ms,
      isolation: config.isolation,
      npm_cache: config.npm_cache,
      clean_session: true as const,
    },
    cases,
    configurations: arms,
    slots,
    confounds: configConfounds(config),
    visibility_limitations: ISOLATION_RESIDUAL_NOTE,
  };
  return { ...body, plan_digest: `sha256:${sha256Hex(JSON.stringify(body))}` };
}

/**
 * Declared values the public `yuurei run` definition cannot apply (the run
 * definition carries only model/timeout/isolation/seed). They stay bound into
 * the arm digest so a config change still changes the plan, but naming them
 * here marks them "recorded, not enforced" — never an advertised bound.
 */
function unenforcedDeclarations(arm: ExperimentArm): string[] {
  const unenforced: string[] = [];
  if (arm.reasoning !== null && arm.reasoning.effort !== null) unenforced.push("reasoning.effort");
  if (arm.token_limits !== null && arm.token_limits.max_output_tokens !== null) {
    unenforced.push("token_limits.max_output_tokens");
  }
  if (arm.permissions !== null) {
    // `policy` is a required label, not a mechanism the runner applies.
    unenforced.push("permissions.policy");
    if (arm.permissions.tools !== null) unenforced.push("permissions.tools");
  }
  return unenforced;
}

/**
 * Every way the arms differ beyond the model id is a confound for a
 * model-level comparison; the exploratory pilot reads arms as whole
 * configurations instead. With two or more arms every differing setting
 * is listed; with one arm there is no cross-arm contrast, but the fixed
 * serial order still lets drift correlate with a repetition or a case.
 */
function configConfounds(config: ExperimentConfig): string[] {
  const confounds: string[] = [];
  if (config.configurations.length > 1) {
    confounds.push("arms are whole configurations (runtime + adapter + model), not isolated model effects");
  }
  confounds.push("usage/cost fields are adapter-native; canonicalization maps known keys only");
  if (config.configurations.length > 1) {
    // The fixed repetition-major → case → arm order gives each arm a
    // different position distribution, so slow environmental drift can
    // correlate with an arm — recorded, not claimed away (#38 review).
    confounds.push("fixed serial order gives arms different positions — slow environmental drift can correlate with an arm");
  }
  confounds.push(ISOLATION_RESIDUAL_NOTE);
  if (config.configurations.length === 1) {
    confounds.push(
      "single-arm experiment — no cross-arm difference is measured",
      // With one arm there is no arm-position contrast, but the fixed
      // serial order still runs repetitions in sequence with every case
      // at the same position within a repetition: slow environmental
      // drift can correlate with a repetition or a case.
      "fixed serial order runs repetitions in sequence and each case at a fixed position — slow environmental drift can correlate with a repetition or a case",
    );
  }
  const differing = (pick: (arm: ExperimentArm) => unknown): boolean =>
    new Set(config.configurations.map((arm) => JSON.stringify(pick(arm)))).size > 1;
  // Free-text `notes` are commentary, not a policy difference — compare the
  // semantic fields only so equal settings with different notes do not
  // inflate the frozen plan's confound list (#38 review).
  const effective = <T extends { notes?: unknown }>(v: T | null): unknown =>
    v === null ? null : { ...v, notes: undefined };
  if (differing((a) => a.runtime)) confounds.push("runtime differs between arms");
  if (differing((a) => a.provider_endpoint)) confounds.push("provider endpoint differs between arms");
  if (differing((a) => effective(a.reasoning))) confounds.push("reasoning settings differ between arms");
  if (differing((a) => effective(a.token_limits))) confounds.push("token limits differ between arms");
  if (differing((a) => effective(a.permissions))) confounds.push("permission/tool policy differs between arms");
  if (differing((a) => a.forward_env)) confounds.push("bridged credential names differ between arms");
  if (differing((a) => a.credential_bridge)) confounds.push("credential mechanism differs between arms");
  return confounds;
}

// ----------------------------------------------------------- preflight ----

export interface ArmPreflight {
  id: string;
  runtime: TrialRuntime;
  model: string;
  installed: boolean | null;
  version: string | null;
  version_supported: boolean | null;
  /** Auth state as `yuurei doctor` reports it — never a credential value. */
  authenticated: boolean | null;
  /** The arm's declared auth-file bridge, or null for env auth. */
  credential_bridge: CredentialBridge | null;
  /**
   * The arm's declared credential mechanism: env names (the default) or a
   * yuurei auth-file bridge.
   */
  auth_method: "env" | "auth-file";
  /**
   * For auth-file arms only: whether the bridge's source file exists under
   * the operator's HOME. Existence only — preflight reads no file contents.
   */
  auth_file_present: boolean | null;
  /**
   * The auth state the arm will actually run with: doctor's env check for
   * env arms, the bridged file's presence for auth-file arms.
   */
  auth_effective: boolean | null;
  ready: boolean;
  detail: string;
}

export interface ExperimentPreflight {
  valid: boolean;
  /** Experiment name when the config parsed; null when it did not. */
  name: string | null;
  config_errors: string[];
  yuurei_version: string | null;
  yuurei_pin_ok: boolean;
  cases: { slug: string; ok: boolean; problems: string[] }[];
  npm_cache: string;
  npm_cache_ok: boolean;
  retention_dir: string;
  retention_writable: boolean;
  required_free_bytes: number | null;
  free_bytes: number | null;
  capacity_ok: boolean | null;
  arms: ArmPreflight[];
  /** True when preflight ran no paid generation — it never does. */
  no_model_calls: true;
}

/**
 * The operator-HOME files each auth-file bridge copies into the cell — the
 * same paths yuurei 1.3.0 reads (`realCodexHome`, `realOpenCodeDataDir`).
 * Preflight checks existence only; contents are credential material.
 */
const AUTH_FILE_DISPLAY: Record<CredentialBridge, string> = {
  "codex-auth-file": "~/.codex/auth.json",
  "opencode-auth-file": "~/.local/share/opencode/auth.json",
};

export function authBridgeSourceFile(bridge: CredentialBridge, homeDir: string = os.homedir()): string {
  return bridge === "codex-auth-file"
    ? path.join(homeDir, ".codex", "auth.json")
    : path.join(homeDir, ".local", "share", "opencode", "auth.json");
}

interface DoctorRuntime {
  runtimeId: string;
  installed: boolean;
  version: string | null;
  versionSupported: boolean | null;
  authUsable: boolean | null;
}

/**
 * Parses `yuurei doctor --json`: one log object per line carrying the runtime
 * status fields. Values only — credential *values* never appear in the
 * report and are never read here either.
 */
export function parseDoctorJson(stdout: string): Map<string, DoctorRuntime> {
  const found = new Map<string, DoctorRuntime>();
  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      continue;
    }
    // Log lines are {level, message, ...fields}; the runtime status line is
    // "<id>: installed" or "<id>: not found" with version/authUsable on top.
    const message = typeof parsed["message"] === "string" ? parsed["message"] : "";
    const match = /^(\S+): (installed|not found)$/.exec(message);
    if (match === null) continue;
    found.set(match[1] as string, {
      runtimeId: match[1] as string,
      installed: match[2] === "installed",
      version: typeof parsed["version"] === "string" ? parsed["version"] : null,
      versionSupported: typeof parsed["versionSupported"] === "boolean" ? parsed["versionSupported"] : null,
      authUsable: typeof parsed["authUsable"] === "boolean" ? parsed["authUsable"] : null,
    });
  }
  return found;
}

/**
 * Configuration preflight: validates the config, every case's workspace
 * (manifest, isolation scan, registry-pinned deps), the npm cache route, the
 * retention dir's capacity, the yuurei pin, and — via `yuurei doctor
 * --json` — each arm's runtime availability and auth state. It performs no
 * generation and reads no credential value: doctor reports auth state only.
 */
export function experimentPreflight(options: {
  configPath: string;
  root?: string;
  /**
   * Subprocess runner — injectable so tests can verify preflight spawns only
   * yuurei/npm and never a runtime (no paid generation, no credential reads).
   */
  runFn?: typeof run;
  /**
   * Injectable existence check for auth-file sources — tests prove the
   * auth-file path without touching the real HOME.
   */
  existsFn?: (file: string) => boolean;
}): ExperimentPreflight {
  const root = options.root ?? repoRoot();
  const runCmd = options.runFn ?? run;
  const fileExists = options.existsFn ?? existsSync;
  let config: ExperimentConfig | undefined;
  let configErrors: string[] = [];
  try {
    config = loadExperimentConfig(options.configPath).config;
  } catch (error) {
    configErrors = error instanceof Error ? error.message.split("\n") : [String(error)];
  }

  const yuureiVersion = runCmd("yuurei", ["--version"]).stdout.trim();
  // `yuurei --version` prints `yuurei/<ver> <platform> node-<ver>` — compare the
  // version token only.
  const yuureiPinOk = /^yuurei\/(\S+)/.exec(yuureiVersion)?.[1] === YUUREI_PIN;

  const cases: ExperimentPreflight["cases"] = [];
  if (config !== undefined) {
    for (const slug of config.cases) {
      const problems: string[] = [];
      try {
        loadCase(slug, root);
      } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error));
      }
      const dir = caseDir(slug, root);
      if (existsSync(dir)) {
        const workspaceDir = path.join(dir, "workspace");
        problems.push(...scanWorkspace(workspaceDir).map((f) => `isolation: ${f.path}: ${f.reason}`));
        problems.push(...installProblems(workspaceDir).map((p) => `workspace deps: ${p}`));
        problems.push(...installProblems(path.join(dir, "grader")).map((p) => `grader deps: ${p}`));
      }
      cases.push({ slug, ok: problems.length === 0, problems });
    }
  }

  let npmCacheOk = false;
  let npmCache = config?.npm_cache ?? "";
  if (config !== undefined) {
    if (config.npm_cache === AMBIENT_CACHE) {
      npmCacheOk = runCmd("npm", ["config", "get", "cache"]).ok;
    } else {
      npmCacheOk = existsSync(path.resolve(root, config.npm_cache));
    }
  }

  const retentionDir = config !== undefined ? path.join(root, config.retention.dir) : "";
  let retentionWritable = false;
  let freeBytes: number | null = null;
  let capacityOk: boolean | null = null;
  if (config !== undefined) {
    try {
      mkdirSync(retentionDir, { recursive: true });
      const probe = path.join(retentionDir, `.preflight-${process.pid}`);
      writeFileSync(probe, "");
      rmSync(probe);
      const stats = statfsSync(retentionDir);
      freeBytes = Number(stats.bavail) * Number(stats.bsize);
      capacityOk = freeBytes >= config.retention.required_free_bytes;
      retentionWritable = true;
    } catch {
      retentionWritable = false;
    }
  }

  const doctor = runCmd("yuurei", ["doctor", "--json"]);
  const runtimes = doctor.ok ? parseDoctorJson(doctor.stdout) : new Map<string, DoctorRuntime>();
  const arms: ArmPreflight[] = (config?.configurations ?? []).map((arm) => {
    const detected = runtimes.get(arm.runtime);
    const authMethod: ArmPreflight["auth_method"] = arm.credential_bridge === null ? "env" : "auth-file";
    const authFilePresent =
      arm.credential_bridge === null ? null : fileExists(authBridgeSourceFile(arm.credential_bridge));
    const blank = {
      id: arm.id,
      runtime: arm.runtime,
      model: arm.model,
      credential_bridge: arm.credential_bridge,
    };
    if (detected === undefined) {
      return {
        ...blank,
        installed: null,
        version: null,
        version_supported: null,
        authenticated: null,
        auth_method: authMethod,
        auth_file_present: authFilePresent,
        auth_effective: null,
        ready: false,
        detail: doctor.ok ? `runtime ${arm.runtime} absent from yuurei doctor` : `yuurei doctor failed: ${doctor.stderr.trim().split("\n")[0] ?? "unknown"}`,
      };
    }
    // `yuurei doctor` reports env-credential auth only; an auth-file arm's
    // usable credential is the bridged file's presence, reported separately.
    const authEffective = authMethod === "env" ? detected.authUsable : authFilePresent;
    const ready = detected.installed && authEffective === true && detected.versionSupported !== false;
    const authDetail =
      authMethod === "env"
        ? detected.authUsable === false
          ? "installed but not authenticated — configure auth to run this arm; preflight changes nothing"
          : detected.authUsable === null
            ? "auth state not checked by this runtime"
            : null
        : authFilePresent === true
          ? `auth-file bridge source present (${AUTH_FILE_DISPLAY[arm.credential_bridge as CredentialBridge]})`
          : `auth-file bridge source missing (${AUTH_FILE_DISPLAY[arm.credential_bridge as CredentialBridge]}) — run the runtime's interactive login first`;
    return {
      ...blank,
      installed: detected.installed,
      version: detected.version,
      version_supported: detected.versionSupported,
      authenticated: detected.authUsable,
      auth_method: authMethod,
      auth_file_present: authFilePresent,
      auth_effective: authEffective,
      ready,
      // An unsupported version blocks the arm regardless of auth state —
      // name it first so a present auth file cannot mask the real blocker.
      detail: !detected.installed
        ? "not installed"
        : detected.versionSupported === false
          ? "installed version is not supported by yuurei"
          : authDetail !== null
            ? authDetail
            : "ready",
    };
  });

  // An arm whose runtime is absent or unauthenticated cannot execute its
  // slots, so it blocks the preflight verdict — reported, never worked around.
  const valid =
    configErrors.length === 0 &&
    yuureiPinOk &&
    cases.every((c) => c.ok) &&
    npmCacheOk &&
    retentionWritable &&
    capacityOk === true &&
    arms.every((arm) => arm.ready);

  return {
    valid,
    name: config?.name ?? null,
    config_errors: configErrors,
    yuurei_version: yuureiVersion || null,
    yuurei_pin_ok: yuureiPinOk,
    cases,
    npm_cache: npmCache,
    npm_cache_ok: npmCacheOk,
    retention_dir: config !== undefined ? config.retention.dir : "",
    retention_writable: retentionWritable,
    required_free_bytes: config?.retention.required_free_bytes ?? null,
    free_bytes: freeBytes,
    capacity_ok: capacityOk,
    arms,
    no_model_calls: true,
  };
}
