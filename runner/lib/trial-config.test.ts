import assert from "node:assert/strict";
import { test } from "node:test";
import { validateTrialConfig } from "./trial-config.js";

const BASE = {
  schema_version: 1,
  runtime: "claude-code",
  model: "fixture-deterministic-1",
  npm_cache: "ambient",
};

test("minimal valid config gets defaults", () => {
  const result = validateTrialConfig({ ...BASE }, "cfg");
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const config = result.config!;
  assert.equal(config.profile, "trial-claude-code");
  assert.equal(config.isolation, "level1");
  assert.equal(config.agent_timeout_ms, null);
  assert.equal(config.collect_timeout_ms, 900_000);
  assert.deepEqual(config.forward_env, []);
  assert.equal(config.credential_bridge, null);
});

test("unknown fields are rejected, not ignored", () => {
  const result = validateTrialConfig({ ...BASE, agent_timeout: 1000 }, "cfg");
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /unknown field "agent_timeout"/);
});

test("non-object config and wrong schema_version are rejected", () => {
  assert.equal(validateTrialConfig(null, "cfg").ok, false);
  assert.equal(validateTrialConfig([], "cfg").ok, false);
  assert.equal(validateTrialConfig({ ...BASE, schema_version: 2 }, "cfg").ok, false);
});

test("runtime must be a supported adapter", () => {
  const result = validateTrialConfig({ ...BASE, runtime: "gpt" }, "cfg");
  assert.equal(result.ok, false);
  assert.match(result.errors.join("\n"), /"runtime" must be one of/);
});

test("forward_env carries names only — KEY=value is refused", () => {
  const ok = validateTrialConfig({ ...BASE, forward_env: ["ANTHROPIC_API_KEY"] }, "cfg");
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  const bad = validateTrialConfig({ ...BASE, forward_env: ["API_KEY=sk-123", "9BAD", "A-B"] }, "cfg");
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join("\n"), /forward_env/);
});

test("credential_bridge binds to its owning runtime", () => {
  const codex = validateTrialConfig(
    { ...BASE, runtime: "codex", credential_bridge: "codex-auth-file" },
    "cfg",
  );
  assert.equal(codex.ok, true, JSON.stringify(codex.errors));
  assert.equal(codex.config!.credential_bridge, "codex-auth-file");

  const wrongRuntime = validateTrialConfig(
    { ...BASE, credential_bridge: "codex-auth-file" },
    "cfg",
  );
  assert.equal(wrongRuntime.ok, false);
  assert.match(wrongRuntime.errors.join("\n"), /credential_bridge.*codex/);

  const unknown = validateTrialConfig({ ...BASE, credential_bridge: "ssh-agent" }, "cfg");
  assert.equal(unknown.ok, false);
  assert.match(unknown.errors.join("\n"), /credential_bridge/);

  // A fixture is a test-only stub — it must never receive a real
  // interactive-login file via the credential bridge.
  const bridgedFixture = validateTrialConfig(
    { ...BASE, runtime: "codex", credential_bridge: "codex-auth-file", fixture: { directives: {} } },
    "cfg",
  );
  assert.equal(bridgedFixture.ok, false);
  assert.match(bridgedFixture.errors.join("\n"), /credential_bridge.*fixture/);
});

test("fixture is only supported for runtimes the stubs emulate", () => {
  const directives = { scenario: "pass" };
  const ok = validateTrialConfig({ ...BASE, fixture: { directives } }, "cfg");
  assert.equal(ok.ok, true);
  const bad = validateTrialConfig({ ...BASE, runtime: "opencode", fixture: { directives } }, "cfg");
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join("\n"), /fixture.*only supported/);
});

test("timeouts must be non-negative integers or null", () => {
  assert.equal(validateTrialConfig({ ...BASE, agent_timeout_ms: -5 }, "cfg").ok, false);
  assert.equal(validateTrialConfig({ ...BASE, agent_timeout_ms: 1.5 }, "cfg").ok, false);
  assert.equal(validateTrialConfig({ ...BASE, collect_timeout_ms: 0 }, "cfg").ok, false);
  assert.equal(validateTrialConfig({ ...BASE, agent_timeout_ms: 30_000 }, "cfg").ok, true);
});

test("isolation must be level0 or level1", () => {
  assert.equal(validateTrialConfig({ ...BASE, isolation: "level2" }, "cfg").ok, false);
  assert.equal(validateTrialConfig({ ...BASE, isolation: "level0" }, "cfg").ok, true);
});

test("npm_cache must be a non-empty path or 'ambient'", () => {
  assert.equal(validateTrialConfig({ ...BASE, npm_cache: "" }, "cfg").ok, false);
  const { npm_cache: _drop, ...withoutCache } = BASE;
  const missing = validateTrialConfig(withoutCache, "cfg");
  assert.equal(missing.ok, false);
  assert.match(missing.errors.join("\n"), /npm_cache/);
});
