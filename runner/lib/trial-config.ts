import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

/**
 * Trial-run configuration. The config file is a maintainer-side JSON document;
 * it is digested verbatim into the requested-trial record so a trial is always
 * attributable to the exact configuration that launched it.
 */

export const TRIAL_RUNTIMES = ["claude-code", "codex", "opencode"] as const;
export type TrialRuntime = (typeof TRIAL_RUNTIMES)[number];

/**
 * Runtimes the deterministic fixture stubs in runner/fixtures emulate. A
 * `fixture` section under any other runtime is rejected — there is no stub to
 * satisfy it, and silently ignoring it would mislabel a real run.
 */
export const FIXTURE_RUNTIMES = ["claude-code", "codex"] as const;

/** The only dependency cache value with a non-path meaning. */
export const AMBIENT_CACHE = "ambient";

/**
 * Yuurei's experimental auth-file bridges (`yuurei run --bridge-*-auth-file`)
 * copy the runtime's interactive-login file into the cell and scrub the copy
 * on exit; the real file is never modified. Each bridge name is bound to the
 * runtime that owns the file — a mismatched pair is a config error, not a
 * silent no-op.
 */
export const CREDENTIAL_BRIDGES = ["codex-auth-file", "opencode-auth-file"] as const;
export type CredentialBridge = (typeof CREDENTIAL_BRIDGES)[number];

export const CREDENTIAL_BRIDGE_RUNTIME: Record<CredentialBridge, TrialRuntime> = {
  "codex-auth-file": "codex",
  "opencode-auth-file": "opencode",
};

export const CREDENTIAL_BRIDGE_FLAGS: Record<CredentialBridge, string> = {
  "codex-auth-file": "--bridge-codex-auth-file",
  "opencode-auth-file": "--bridge-opencode-auth-file",
};

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface TrialConfig {
  schema_version: 1;
  runtime: TrialRuntime;
  /** Yuurei profile name to scaffold for this trial. */
  profile: string;
  /** Requested model id recorded in the run definition; null = runtime default. */
  model: string | null;
  isolation: "level0" | "level1";
  /** Agent-side timeout handed to `yuurei run` (its `timeout` field). */
  agent_timeout_ms: number | null;
  /** Bound on the controller's post-exit collect/reconstruct/grade work. */
  collect_timeout_ms: number;
  /**
   * Environment variable *names* forwarded from the controller's environment
   * into the yuurei invocation (and thereby the adapter credential bridge).
   * Names only — values are never read into the trial record.
   */
  forward_env: string[];
  /**
   * Optional yuurei auth-file bridge for runtimes authenticated by an
   * interactive login instead of an API key (e.g. a ChatGPT codex login).
   * `null` means the env-name bridge only.
   */
  credential_bridge: CredentialBridge | null;
  /**
   * Offline npm cache provisioned into the cell via a seeded `.npmrc` (the
   * bootstrap route the spike proved). `"ambient"` resolves the npm default
   * cache directory; otherwise a host path.
   */
  npm_cache: string;
  /** Fixture runtime for deterministic offline verification runs. */
  fixture?: { directives: Record<string, unknown> };
}

const KNOWN_KEYS = new Set([
  "schema_version",
  "runtime",
  "profile",
  "model",
  "isolation",
  "agent_timeout_ms",
  "collect_timeout_ms",
  "forward_env",
  "credential_bridge",
  "npm_cache",
  "fixture",
  "task_wrapper",
]);

const DEFAULT_COLLECT_TIMEOUT_MS = 900_000;

export interface TrialConfigResult {
  ok: boolean;
  config?: TrialConfig;
  errors: string[];
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/**
 * Validates a parsed config object. Fails closed: unknown fields and wrong
 * types are errors rather than silently ignored, because a mistyped key
 * (e.g. `agent_timeout` vs `agent_timeout_ms`) would change run semantics
 * without anyone noticing.
 */
export function validateTrialConfig(value: unknown, source: string): TrialConfigResult {
  const errors: string[] = [];
  const fail = (message: string): void => {
    errors.push(`${source}: ${message}`);
  };
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, errors: [`${source}: config must be a JSON object`] };
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!KNOWN_KEYS.has(key)) fail(`unknown field "${key}"`);
  }
  if (record["schema_version"] !== 1) fail(`"schema_version" must be 1`);

  const runtime = record["runtime"];
  if (!TRIAL_RUNTIMES.includes(runtime as TrialRuntime)) {
    fail(`"runtime" must be one of ${TRIAL_RUNTIMES.join(", ")}`);
  }

  const profile = record["profile"] ?? `trial-${runtime}`;
  if (typeof profile !== "string" || !/^[A-Za-z0-9_-]+$/.test(profile)) {
    fail(`"profile" must be a non-empty name of [A-Za-z0-9_-]`);
  }

  const model = record["model"] ?? null;
  if (model !== null && typeof model !== "string") fail(`"model" must be a string or null`);
  if (typeof model === "string" && model.length === 0) fail(`"model" must not be empty`);

  const isolation = record["isolation"] ?? "level1";
  if (isolation !== "level0" && isolation !== "level1") fail(`"isolation" must be level0 or level1`);

  const agentTimeout = record["agent_timeout_ms"] ?? null;
  if (agentTimeout !== null && !isNonNegativeInt(agentTimeout)) {
    fail(`"agent_timeout_ms" must be a non-negative integer or null`);
  }
  const collectTimeout = record["collect_timeout_ms"] ?? DEFAULT_COLLECT_TIMEOUT_MS;
  if (!isNonNegativeInt(collectTimeout) || collectTimeout === 0) {
    fail(`"collect_timeout_ms" must be a positive integer`);
  }

  const forwardEnv = record["forward_env"] ?? [];
  if (!Array.isArray(forwardEnv) || forwardEnv.some((v) => typeof v !== "string" || !ENV_NAME.test(v))) {
    // Names only: an entry like "KEY=value" would smuggle a secret into the
    // config and the record, so the shape is a bare identifier.
    fail(`"forward_env" must be an array of environment variable names`);
  }

  const credentialBridge = record["credential_bridge"] ?? null;
  if (credentialBridge !== null) {
    if (!CREDENTIAL_BRIDGES.includes(credentialBridge as CredentialBridge)) {
      fail(`"credential_bridge" must be one of ${CREDENTIAL_BRIDGES.join(", ")} or null`);
    } else if (CREDENTIAL_BRIDGE_RUNTIME[credentialBridge as CredentialBridge] !== runtime) {
      fail(
        `"credential_bridge" "${String(credentialBridge)}" only applies to runtime "${CREDENTIAL_BRIDGE_RUNTIME[credentialBridge as CredentialBridge]}"`,
      );
    } else if (record["fixture"] !== undefined) {
      // The bridge copies a real interactive-login file into the cell —
      // a test-only fixture must never receive real credentials.
      fail(`"credential_bridge" cannot be combined with "fixture"`);
    }
  }

  const npmCache = record["npm_cache"];
  if (typeof npmCache !== "string" || npmCache.length === 0) {
    fail(`"npm_cache" must be a non-empty path or "${AMBIENT_CACHE}"`);
  }

  const fixture = record["fixture"];
  if (fixture !== undefined) {
    if (!(FIXTURE_RUNTIMES as readonly string[]).includes(runtime as string)) {
      fail(`"fixture" is only supported for runtimes ${FIXTURE_RUNTIMES.join(", ")} (the stubs emulate those CLIs)`);
    } else if (typeof fixture !== "object" || fixture === null || Array.isArray(fixture)) {
      fail(`"fixture" must be an object with a "directives" object`);
    } else {
      const directives = (fixture as Record<string, unknown>)["directives"];
      if (typeof directives !== "object" || directives === null || Array.isArray(directives)) {
        fail(`"fixture.directives" must be an object`);
      }
    }
  }

  const taskWrapper = record["task_wrapper"] ?? "verbatim";
  if (taskWrapper !== "verbatim") fail(`"task_wrapper" must be "verbatim"`);

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors,
    config: {
      schema_version: 1,
      runtime: runtime as TrialRuntime,
      profile: profile as string,
      model: model as string | null,
      isolation: isolation as "level0" | "level1",
      agent_timeout_ms: agentTimeout as number | null,
      collect_timeout_ms: collectTimeout as number,
      forward_env: forwardEnv as string[],
      credential_bridge: credentialBridge as CredentialBridge | null,
      npm_cache: npmCache as string,
      ...(fixture === undefined
        ? {}
        : { fixture: { directives: (fixture as { directives: Record<string, unknown> }).directives } }),
    },
  };
}

export interface LoadedTrialConfig {
  config: TrialConfig;
  /** SHA-256 of the config file's exact bytes — the experiment/config digest. */
  digest: string;
}

export function loadTrialConfig(file: string): LoadedTrialConfig {
  if (!existsSync(file)) throw new Error(`trial config not found: ${file}`);
  const bytes = readFileSync(file);
  const parsed: unknown = JSON.parse(bytes.toString("utf8"));
  const result = validateTrialConfig(parsed, file);
  if (!result.ok || result.config === undefined) {
    throw new Error(result.errors.join("\n"));
  }
  return { config: result.config, digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}` };
}
