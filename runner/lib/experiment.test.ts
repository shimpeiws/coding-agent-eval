import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { repoRoot } from "../../scripts/lib/paths.js";
import type { run } from "../../scripts/lib/exec.js";
import {
  experimentPreflight,
  generatePlan,
  parseDoctorJson,
  PILOT_CASES,
  validateExperimentConfig,
} from "./experiment.js";

const ROOT = repoRoot();

function arm(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    runtime: "claude-code",
    provider_endpoint: "https://api.anthropic.com",
    model: "claude-sonnet-4-5-20250929",
    reasoning: { effort: null, notes: "not settable via the public run definition" },
    token_limits: { max_output_tokens: null, notes: "provider default" },
    permissions: { policy: "runtime-cli-default", tools: null, notes: "adapter defaults" },
    network: "host",
    clean_session: true,
    forward_env: ["ANTHROPIC_API_KEY"],
    ...overrides,
  };
}

function baseConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: 1,
    name: "pilot-24",
    cases: [...PILOT_CASES],
    repetitions: 3,
    concurrency: 1,
    retries: 0,
    agent_timeout_ms: 1_800_000,
    collect_timeout_ms: 900_000,
    expected_slots: 24,
    npm_cache: "ambient",
    isolation: "level1",
    yuurei_version: "1.3.0",
    retention: { dir: "out/experiments/pilot-24", required_free_bytes: 1 },
    configurations: [
      arm("frontier-a"),
      arm("frontier-b", {
        runtime: "codex",
        model: "gpt-5.1-codex",
        provider_endpoint: "https://api.openai.com",
      }),
    ],
    ...overrides,
  };
}

test("the pilot config validates and plans exactly 24 slots", () => {
  const result = validateExperimentConfig(baseConfig(), "cfg");
  assert.equal(result.ok, true, result.errors.join("\n"));
  const plan = generatePlan(result.config!, "sha256:cfg", ROOT);
  assert.equal(plan.slots.length, 24);
  assert.equal(plan.execution.concurrency, 1);
  assert.equal(plan.execution.retries, 0);
  assert.equal(plan.execution.agent_timeout_ms, 1_800_000);
});

test("slot ids are stable and the order is rep-major, then case, then arm", () => {
  const result = validateExperimentConfig(baseConfig(), "cfg");
  const plan = generatePlan(result.config!, "sha256:cfg", ROOT);
  assert.equal(plan.slots[0]?.slot_id, "pilot-24/completed-run-adoption/frontier-a/r1");
  assert.equal(plan.slots[1]?.slot_id, "pilot-24/completed-run-adoption/frontier-b/r1");
  assert.equal(plan.slots[2]?.slot_id, "pilot-24/durable-review-state/frontier-a/r1");
  // Repetition 2 begins only after every case × arm of repetition 1.
  assert.equal(plan.slots[8]?.slot_id, "pilot-24/completed-run-adoption/frontier-a/r2");
  assert.equal(plan.slots[23]?.slot_id, "pilot-24/publication-evidence-recovery/frontier-b/r3");
  // Orders are a dense 0..23 enumeration — a missing slot cannot hide.
  assert.deepEqual(plan.slots.map((s) => s.order), Array.from({ length: 24 }, (_, i) => i));
});

test("plan generation is deterministic — same inputs, same digest", () => {
  const result = validateExperimentConfig(baseConfig(), "cfg");
  const a = generatePlan(result.config!, "sha256:cfg", ROOT);
  const b = generatePlan(result.config!, "sha256:cfg", ROOT);
  assert.equal(a.plan_digest, b.plan_digest);
  // And the digest moves when a case tree changes identity.
  const c = generatePlan(result.config!, "sha256:other", ROOT);
  assert.notEqual(a.plan_digest, c.plan_digest);
});

test("pinned case and grader versions land in the plan", () => {
  const result = validateExperimentConfig(baseConfig(), "cfg");
  const plan = generatePlan(result.config!, "sha256:cfg", ROOT);
  for (const pinned of plan.cases) {
    assert.ok(pinned.case_tree_digest.startsWith("sha256:"));
    assert.ok(pinned.grader_tree_digest.startsWith("sha256:"));
    assert.ok(pinned.task_sha256.startsWith("sha256:"));
  }
  assert.deepEqual(plan.configurations.map((a) => a.id), ["frontier-a", "frontier-b"]);
});

test("confounds name the inter-arm differences honestly", () => {
  const result = validateExperimentConfig(baseConfig(), "cfg");
  const plan = generatePlan(result.config!, "sha256:cfg", ROOT);
  assert.ok(plan.confounds.some((c) => c.includes("runtime differs")));
  assert.ok(plan.confounds.some((c) => c.includes("provider endpoint differs")));
  assert.ok(plan.visibility_limitations.includes("level0/level1"));
  assert.ok(plan.confounds.some((c) => c.includes("positions")));
});

test("a single-arm plan records no cross-arm confounds", () => {
  const result = validateExperimentConfig(
    baseConfig({ expected_slots: 12, configurations: [arm("frontier-b")] }),
    "cfg",
  );
  const plan = generatePlan(result.config!, "sha256:cfg", ROOT);
  assert.ok(plan.confounds.some((c) => c.includes("single-arm")));
  assert.ok(plan.confounds.some((c) => c.includes("repetition") && c.includes("case")));
  assert.equal(plan.confounds.some((c) => c.includes("positions")), false);
  assert.equal(plan.confounds.some((c) => c.includes("whole configurations")), false);
  assert.equal(plan.confounds.some((c) => c.includes("differs")), false);
});

test("credential_bridge binds to its owning runtime and differences are a confound", () => {
  const wrongRuntime = validateExperimentConfig(
    baseConfig({
      configurations: [
        arm("frontier-a", { credential_bridge: "codex-auth-file" }),
        arm("frontier-b", { runtime: "codex", model: "gpt-5.1-codex" }),
      ],
    }),
    "cfg",
  );
  assert.equal(wrongRuntime.ok, false);
  assert.match(wrongRuntime.errors.join(";"), /credential_bridge.*codex/);

  const unknown = validateExperimentConfig(
    baseConfig({ configurations: [arm("frontier-a", { credential_bridge: "ssh" }), arm("frontier-b")] }),
    "cfg",
  );
  assert.equal(unknown.ok, false);

  const bridged = validateExperimentConfig(
    baseConfig({
      configurations: [
        arm("frontier-a"),
        arm("frontier-b", {
          runtime: "codex",
          model: "gpt-5.1-codex",
          provider_endpoint: "https://api.openai.com",
          credential_bridge: "codex-auth-file",
        }),
      ],
    }),
    "cfg",
  );
  assert.equal(bridged.ok, true, bridged.errors.join(";"));
  const plan = generatePlan(bridged.config!, "sha256:cfg", ROOT);
  assert.ok(plan.confounds.some((c) => c.includes("credential mechanism differs")));
});

test("confounds ignore free-text notes differences between arms (#38)", () => {
  // Same effective settings with different notes must not inflate the
  // confound list — notes are commentary, not a policy difference.
  const result = validateExperimentConfig(
    baseConfig({
      configurations: [
        arm("frontier-a", { reasoning: { effort: "high", notes: "first wording" } }),
        arm("frontier-b", {
          runtime: "codex",
          model: "gpt-5.1-codex",
          provider_endpoint: "https://api.openai.com",
          reasoning: { effort: "high", notes: "rephrased identical setting" },
        }),
      ],
    }),
    "cfg",
  );
  assert.equal(result.ok, true, result.errors.join(";"));
  const plan = generatePlan(result.config!, "sha256:cfg", ROOT);
  assert.equal(
    plan.confounds.some((c) => c.includes("reasoning settings differ")),
    false,
  );
});

test("declared limits the run definition cannot apply are labeled unenforced", () => {
  const result = validateExperimentConfig(
    baseConfig({
      configurations: [
        arm("frontier-a", {
          reasoning: { effort: "high", notes: "declared intent; no CLI knob" },
          token_limits: { max_output_tokens: 8192, notes: "declared intent; no CLI knob" },
          permissions: { policy: "no-network", tools: ["Read"], notes: "declared intent; no CLI knob" },
        }),
        arm("frontier-b", { runtime: "codex", model: "gpt-5.1-codex" }),
      ],
    }),
    "cfg",
  );
  assert.equal(result.ok, true, result.errors.join("\n"));
  const plan = generatePlan(result.config!, "sha256:cfg", ROOT);
  const frontierA = plan.configurations.find((a) => a.id === "frontier-a");
  assert.deepEqual(frontierA?.unenforced.sort(), [
    "permissions.policy",
    "permissions.tools",
    "reasoning.effort",
    "token_limits.max_output_tokens",
  ]);
  // All-null declarations still mark the descriptive policy label only.
  const frontierB = plan.configurations.find((a) => a.id === "frontier-b");
  assert.deepEqual(frontierB?.unenforced, ["permissions.policy"]);
});

test("expected_slots rejects a dropped slot", () => {
  const result = validateExperimentConfig(baseConfig({ expected_slots: 23 }), "cfg");
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /expected_slots.*23.*= 24/s);
});

test("floating model ids, missing bounds, and unconfigured fields fail", () => {
  for (const mutate of [
    { configurations: [arm("a"), arm("b", { model: "latest" })] },
    { configurations: [arm("a"), arm("b", { model: "claude-sonnet-4-5:latest" })] },
    { agent_timeout_ms: null },
    { agent_timeout_ms: 0 },
    { configurations: [arm("a"), arm("b", { provider_endpoint: "http://insecure.example.com" })] },
    { configurations: [arm("a"), arm("b", { network: "unrestricted" })] },
    { configurations: [arm("a"), arm("b", { clean_session: false })] },
    { configurations: [arm("a"), arm("b", { forward_env: ["KEY=value"] })] },
    { concurrency: 2 },
    { retries: 1 },
  ]) {
    const result = validateExperimentConfig(baseConfig(mutate), "cfg");
    assert.equal(result.ok, false, JSON.stringify(mutate));
  }
});

test("duplicate cases and configuration ids are rejected", () => {
  const dupCase = validateExperimentConfig(
    baseConfig({ cases: [...PILOT_CASES, PILOT_CASES[0]], expected_slots: 30 }),
    "cfg",
  );
  assert.equal(dupCase.ok, false);
  assert.match(dupCase.errors.join("\n"), /duplicates/);
  const dupArm = validateExperimentConfig(
    baseConfig({ configurations: [arm("frontier-a"), arm("frontier-a")] }),
    "cfg",
  );
  assert.equal(dupArm.ok, false);
  assert.match(dupArm.errors.join("\n"), /duplicate configuration ids/);
});

test("retention must live under a gitignored prefix with a positive capacity", () => {
  for (const retention of [
    { dir: "experiments/evidence", required_free_bytes: 1 },
    { dir: "/tmp/abs", required_free_bytes: 1 },
    // Normalization must not escape the gitignored prefix — consumers
    // path.join the dir under the repo root.
    { dir: "out/../experiments", required_free_bytes: 1 },
    { dir: "out/../../../../tmp/x", required_free_bytes: 1 },
    { dir: "out/experiments/x", required_free_bytes: 0 },
    { dir: "out/experiments/x", required_free_bytes: -1 },
  ]) {
    const result = validateExperimentConfig(baseConfig({ retention }), "cfg");
    assert.equal(result.ok, false, JSON.stringify(retention));
  }
});

test("unknown fields fail closed at both levels", () => {
  assert.equal(validateExperimentConfig(baseConfig({ surprise: 1 }), "cfg").ok, false);
  assert.equal(
    validateExperimentConfig(baseConfig({ configurations: [arm("a"), arm("b", { effort: "max" })] }), "cfg").ok,
    false,
  );
});

test("unknown fields inside nested objects are rejected, not silently ignored (#38)", () => {
  // A typo inside reasoning/token_limits/permissions/retention must surface —
  // the fail-closed contract applies at every nesting level.
  for (const config of [
    baseConfig({ configurations: [arm("a", { reasoning: { effort: "max", nots: "typo" } }), arm("b")] }),
    baseConfig({
      configurations: [arm("a", { token_limits: { max_output_tokens: 10, ceiling: 5 } }), arm("b")],
    }),
    baseConfig({
      configurations: [arm("a", { permissions: { policy: "p", toolz: [] } }), arm("b")],
    }),
    baseConfig({ retention: { dir: "out/x", required_free_bytes: 1, compress: true } }),
  ]) {
    const result = validateExperimentConfig(config, "cfg");
    assert.equal(result.ok, false);
    assert.match(result.errors.join(";"), /unknown field/);
  }
});

test("preflight reports config errors instead of dying before its diagnostic report", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "exp-preflight-"));
  try {
    const broken = path.join(dir, "broken.json");
    writeFileSync(broken, `${JSON.stringify({ schema_version: 1, bogus: true })}\n`);
    const cli = spawnSync(
      process.execPath,
      [path.join(ROOT, "dist", "runner", "experiment.js"), "--config", broken, "--preflight"],
      { encoding: "utf8" },
    );
    assert.equal(cli.status, 3, `stdout:\n${cli.stdout}\nstderr:\n${cli.stderr}`);
    assert.match(cli.stdout, /BLOCKED/);
    assert.match(cli.stderr, /unknown field "bogus"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("preflight reports a missing case's problems instead of throwing in generatePlan", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "exp-preflight-"));
  try {
    const cfg = path.join(dir, "cfg.json");
    writeFileSync(
      cfg,
      `${JSON.stringify(
        baseConfig({ cases: ["no-such-case"], repetitions: 1, expected_slots: 2 }),
      )}\n`,
    );
    const cli = spawnSync(
      process.execPath,
      [path.join(ROOT, "dist", "runner", "experiment.js"), "--config", cfg, "--preflight"],
      { encoding: "utf8" },
    );
    assert.equal(cli.status, 3, `stdout:\n${cli.stdout}\nstderr:\n${cli.stderr}`);
    assert.match(cli.stdout, /BLOCKED/);
    assert.match(cli.stdout, /case no-such-case: FAIL/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("preflight spawns only yuurei/npm and the report carries no credential value", () => {
  const sentinel = "EVAL-TEST-SECRET-0xCAFE";
  process.env["ANTHROPIC_API_KEY"] = sentinel;
  process.env["CODEX_API_KEY"] = sentinel;
  const dir = mkdtempSync(path.join(os.tmpdir(), "exp-preflight-"));
  const retentionDir = path.join(ROOT, "scratch", `exp-preflight-${process.pid}`);
  try {
    const cfg = path.join(dir, "cfg.json");
    writeFileSync(
      cfg,
      `${JSON.stringify(
        baseConfig({
          retention: { dir: `scratch/exp-preflight-${process.pid}`, required_free_bytes: 1 },
        }),
      )}\n`,
    );
    const spawned: string[] = [];
    const fakeRun: typeof run = (command, args) => {
      spawned.push(command);
      if (command === "yuurei" && args[0] === "--version") {
        return { status: 0, stdout: "yuurei/1.3.0 test node-v0", stderr: "", ok: true };
      }
      if (command === "yuurei" && args[0] === "doctor") {
        return {
          status: 0,
          stdout: [
            '{"level":"info","message":"claude-code: installed","version":"1.0.0","versionSupported":true,"authUsable":true}',
            '{"level":"info","message":"codex: installed","version":"0.55.0","versionSupported":true,"authUsable":true}',
          ].join("\n"),
          stderr: "",
          ok: true,
        };
      }
      return { status: 0, stdout: `${dir}/npm-cache\n`, stderr: "", ok: true };
    };
    const report = experimentPreflight({ configPath: cfg, runFn: fakeRun });
    // No agent runtime is ever spawned — only the yuurei and npm probes.
    assert.deepEqual([...new Set(spawned)].sort(), ["npm", "yuurei"]);
    const serialized = JSON.stringify(report);
    assert.equal(serialized.includes(sentinel), false, "a credential value must never reach the report");
    assert.equal(report.valid, true, JSON.stringify(report.config_errors));
  } finally {
    delete process.env["ANTHROPIC_API_KEY"];
    delete process.env["CODEX_API_KEY"];
    rmSync(dir, { recursive: true, force: true });
    rmSync(retentionDir, { recursive: true, force: true });
  }
});

test("preflight judges an auth-file arm by the bridge source, not doctor's env check", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "exp-preflight-"));
  const retentionDir = path.join(ROOT, "scratch", `exp-authfile-${process.pid}`);
  try {
    const cfg = path.join(dir, "cfg.json");
    writeFileSync(
      cfg,
      `${JSON.stringify(
        baseConfig({
          retention: { dir: `scratch/exp-authfile-${process.pid}`, required_free_bytes: 1 },
          configurations: [
            arm("frontier-b", {
              runtime: "codex",
              model: "gpt-5.1-codex",
              provider_endpoint: "https://api.openai.com",
              forward_env: [],
              credential_bridge: "codex-auth-file",
            }),
          ],
          expected_slots: 12,
        }),
      )}\n`,
    );
    const fakeRun: typeof run = (command, args) => {
      if (command === "yuurei" && args[0] === "--version") {
        return { status: 0, stdout: "yuurei/1.3.0 test node-v0", stderr: "", ok: true };
      }
      if (command === "yuurei" && args[0] === "doctor") {
        // doctor reports env-auth only — codex has no API key here.
        return {
          status: 0,
          stdout: '{"level":"info","message":"codex: installed","version":"0.55.0","versionSupported":true,"authUsable":false}',
          stderr: "",
          ok: true,
        };
      }
      return { status: 0, stdout: `${dir}/npm-cache\n`, stderr: "", ok: true };
    };
    const ready = experimentPreflight({ configPath: cfg, runFn: fakeRun, existsFn: () => true });
    const armReport = ready.arms[0]!;
    assert.equal(armReport.auth_method, "auth-file");
    assert.equal(armReport.auth_file_present, true);
    assert.equal(armReport.auth_effective, true);
    assert.equal(armReport.authenticated, false, "doctor's env check stays raw");
    assert.equal(armReport.ready, true);
    assert.equal(ready.valid, true);

    const missing = experimentPreflight({ configPath: cfg, runFn: fakeRun, existsFn: () => false });
    assert.equal(missing.arms[0]!.auth_file_present, false);
    assert.equal(missing.arms[0]!.ready, false);
    assert.equal(missing.valid, false);
    assert.match(missing.arms[0]!.detail, /auth-file bridge source missing/);

    // An unsupported runtime version blocks the arm no matter how healthy
    // the auth file is — the detail must name the version, not the auth.
    const unsupported: typeof run = (command, args) => {
      if (command === "yuurei" && args[0] === "--version") {
        return { status: 0, stdout: "yuurei/1.3.0 test node-v0", stderr: "", ok: true };
      }
      if (command === "yuurei" && args[0] === "doctor") {
        return {
          status: 0,
          stdout: '{"level":"info","message":"codex: installed","version":"0.1.0","versionSupported":false,"authUsable":false}',
          stderr: "",
          ok: true,
        };
      }
      return { status: 0, stdout: `${dir}/npm-cache\n`, stderr: "", ok: true };
    };
    const blocked = experimentPreflight({ configPath: cfg, runFn: unsupported, existsFn: () => true });
    assert.equal(blocked.arms[0]!.ready, false);
    assert.match(blocked.arms[0]!.detail, /not supported by yuurei/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(retentionDir, { recursive: true, force: true });
  }
});

test("parseDoctorJson reads per-runtime install/auth lines", () => {
  const stdout = [
    '{"level":"info","message":"claude-code: not found"}',
    '{"level":"info","message":"codex: installed","version":"0.55.0","versionSupported":true,"authUsable":false}',
    '{"level":"warn","message":"codex: authentication required — next steps","authGuidance":"export CODEX_API_KEY"}',
    '{"level":"info","message":"opencode: installed","version":"1.2.3","versionSupported":true,"authUsable":true}',
    '{"level":"info","message":"output directory writable: true"}',
  ].join("\n");
  const runtimes = parseDoctorJson(stdout);
  assert.equal(runtimes.get("claude-code")?.installed, false);
  assert.equal(runtimes.get("codex")?.installed, true);
  assert.equal(runtimes.get("codex")?.authUsable, false);
  assert.equal(runtimes.get("codex")?.version, "0.55.0");
  assert.equal(runtimes.get("opencode")?.authUsable, true);
  assert.equal(runtimes.has("output"), false, "non-runtime lines are ignored");
});
