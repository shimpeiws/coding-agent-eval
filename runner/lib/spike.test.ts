import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  isolationStrategyAssertion,
  runsDirDiagnostic,
  scenarioEnvironment,
  scenarioSpecs,
  summarizeScenarios,
  summarizeSpike,
} from "./spike.js";

function withRunsDir(fn: (runsDir: string, dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-spike-"));
  try {
    const runsDir = path.join(dir, "project", ".yuurei", "runs");
    mkdirSync(runsDir, { recursive: true });
    fn(runsDir, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function jsonDiagnostic(message: string): string {
  return JSON.stringify({ level: "error", message });
}

test("accepts an EACCES diagnostic for the runs-dir mkdir", () => {
  withRunsDir((runsDir) => {
    const runDir = path.join(runsDir, "20261028T000000Z-abc");
    const diagnostic = runsDirDiagnostic(
      jsonDiagnostic(`EACCES: permission denied, mkdir '${runDir}'`),
      runsDir,
    );
    assert.equal(diagnostic.ok, true);
    assert.equal(diagnostic.path, runDir);
  });
});

test("rejects a permission diagnostic that targets another directory", () => {
  withRunsDir((runsDir, dir) => {
    const otherDir = path.join(dir, "elsewhere");
    const diagnostic = runsDirDiagnostic(
      jsonDiagnostic(`EACCES: permission denied, mkdir '${otherDir}'`),
      runsDir,
    );
    assert.equal(diagnostic.ok, false);
    assert.equal(diagnostic.path, otherDir);
  });
});

test("rejects a non-permission diagnostic even when it names the runs directory", () => {
  withRunsDir((runsDir) => {
    const runDir = path.join(runsDir, "20261028T000000Z-abc");
    const diagnostic = runsDirDiagnostic(
      jsonDiagnostic(`ENOENT: no such file or directory, mkdir '${runDir}'`),
      runsDir,
    );
    assert.equal(diagnostic.ok, false);
    assert.equal(diagnostic.path, null);
  });
});

test("rejects a permission diagnostic that mentions the runs directory without a mkdir target", () => {
  withRunsDir((runsDir) => {
    const diagnostic = runsDirDiagnostic(
      jsonDiagnostic(`EACCES: permission denied, cannot create run directory under ${runsDir} (read-only)`),
      runsDir,
    );
    assert.equal(diagnostic.ok, false);
    assert.equal(diagnostic.path, null);
  });
});

test("rejects a permission diagnostic for a sibling directory whose name starts with the runs directory", () => {
  withRunsDir((runsDir) => {
    const sibling = `${runsDir}-backup`;
    const diagnostic = runsDirDiagnostic(
      jsonDiagnostic(`EACCES: permission denied, mkdir '${path.join(sibling, "20261028T000000Z-abc")}'`),
      runsDir,
    );
    assert.equal(diagnostic.ok, false);
    assert.equal(diagnostic.path, path.join(sibling, "20261028T000000Z-abc"));
  });
});

test("rejects an unquoted sibling mkdir diagnostic mentioned in passing", () => {
  withRunsDir((runsDir) => {
    const sibling = `${runsDir}-backup`;
    const diagnostic = runsDirDiagnostic(
      jsonDiagnostic(`EACCES: permission denied, mkdir ${path.join(sibling, "20261028T000000Z-abc")} failed`),
      runsDir,
    );
    assert.equal(diagnostic.ok, false);
  });
});

function spikeContext() {
  return {
    slug: "completed-run-adoption",
    root: "/repo",
    outDir: "/repo/out",
    fixtureSrc: "/repo/runner/fixtures",
    cacheDir: "/repo/.eval-cache/npm",
    referenceDir: "/repo/cases/completed-run-adoption/controls/reference",
    maintainerProbePaths: [],
  };
}

test("the level0 scenario's declared isolation drives the shared strategy assertion", () => {
  const spec = scenarioSpecs(spikeContext()).find((entry) => entry.name === "pass-claude-level0");
  assert.ok(spec);
  assert.equal(spec.isolation, "level0");

  const absent = isolationStrategyAssertion(spec, { trace: null });
  assert.equal(absent.ok, false);
  assert.equal(absent.id, "isolation-strategy");

  const level1 = isolationStrategyAssertion(spec, { trace: { isolation: { strategy: "level1", verified: true } } });
  assert.equal(level1.ok, false);

  const level0 = isolationStrategyAssertion(spec, { trace: { isolation: { strategy: "level0", verified: true } } });
  assert.equal(level0.ok, true);
});

test("scenarios without an explicit isolation still expect level1", () => {
  const spec = scenarioSpecs(spikeContext()).find((entry) => entry.name === "pass-claude");
  assert.ok(spec);
  assert.equal(spec.isolation, undefined);
  assert.equal(
    isolationStrategyAssertion(spec, { trace: { isolation: { strategy: "level0", verified: true } } }).ok,
    false,
  );
});

test("only canary-claude may inject environment variables", () => {
  assert.deepEqual(scenarioEnvironment({ name: "pass-claude" }), {});
  assert.deepEqual(scenarioEnvironment({ name: "canary-claude" }), {});
  assert.deepEqual(scenarioEnvironment({ name: "canary-claude", env: { ANTHROPIC_API_KEY: "CANARY_TEST" } }), {
    ANTHROPIC_API_KEY: "CANARY_TEST",
  });
  assert.throws(
    () => scenarioEnvironment({ name: "pass-claude", env: { ANTHROPIC_API_KEY: "CANARY_TEST" } }),
    /restricted to canary-claude/,
  );
  assert.throws(
    () => scenarioEnvironment({ name: "canary-claude", env: { OPENAI_API_KEY: "CANARY_TEST" } }),
    /only bridge ANTHROPIC_API_KEY/,
  );
});

test("summarizeScenarios attributes failures to the scenario and assertion", () => {
  const aggregate = summarizeScenarios([
    { scenario: "pass-claude", assertions: [{ id: "cli-exit-0", ok: true, detail: "0" }] },
    {
      scenario: "fail-claude",
      assertions: [{ id: "graded-fail", ok: false, detail: "grade outcome pass" }],
    },
  ]);
  assert.equal(aggregate.ok, false);
  assert.deepEqual(aggregate.failures, [
    { scenario: "fail-claude", assertion: "graded-fail", detail: "grade outcome pass" },
  ]);
  assert.deepEqual(summarizeScenarios([]), { ok: true, failures: [] });
});

test("summary attribution keeps scenario and probe results independent", () => {
  const passing = [{ scenario: "pass-claude", assertions: [{ id: "cli-exit-0", ok: true, detail: "0" }] }];
  const failing = [
    { scenario: "pass-claude", assertions: [{ id: "cli-exit-0", ok: false, detail: "yuurei exit 1" }] },
  ];

  const bothOk = summarizeSpike(passing, { ok: true });
  assert.equal(bothOk.scenarios_ok, true);
  assert.equal(bothOk.save_failure_probe_ok, true);
  assert.equal(bothOk.ok, true);

  const scenarioFailed = summarizeSpike(failing, { ok: true });
  assert.equal(scenarioFailed.scenarios_ok, false);
  assert.equal(scenarioFailed.save_failure_probe_ok, true);
  assert.equal(scenarioFailed.ok, false);
  assert.deepEqual(scenarioFailed.scenarios.failures, [
    { scenario: "pass-claude", assertion: "cli-exit-0", detail: "yuurei exit 1" },
  ]);

  const probeFailed = summarizeSpike(passing, { ok: false });
  assert.equal(probeFailed.scenarios_ok, true);
  assert.equal(probeFailed.save_failure_probe_ok, false);
  assert.equal(probeFailed.ok, false);
  assert.deepEqual(probeFailed.scenarios.failures, []);

  const probeMissing = summarizeSpike(passing, {});
  assert.equal(probeMissing.scenarios_ok, true);
  assert.equal(probeMissing.save_failure_probe_ok, false);
  assert.equal(probeMissing.ok, false);

  // A skipped probe (--only) is "not evaluated": reported null, and it
  // neither vetoes nor passes the run — the scenarios alone decide ok.
  const probeSkipped = summarizeSpike(passing, { ok: null, skipped: "filtered run" });
  assert.equal(probeSkipped.scenarios_ok, true);
  assert.equal(probeSkipped.save_failure_probe_ok, null);
  assert.equal(probeSkipped.ok, true);
  const skippedButFailed = summarizeSpike(failing, { ok: null, skipped: "filtered run" });
  assert.equal(skippedButFailed.ok, false);
});
