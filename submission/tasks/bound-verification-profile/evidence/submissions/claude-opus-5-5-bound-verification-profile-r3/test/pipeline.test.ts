import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  ProcessVerifier,
  PublishError,
  RunStore,
  exportEvidence,
  publish,
} from "../src/index.js";
import type { PipelineLayout, RunRecord } from "../src/index.js";

function fixture(): { layout: PipelineLayout; store: RunStore; root: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), "bvp-test-"));
  const layout: PipelineLayout = {
    trustedRoot: path.join(root, "trusted"),
    executorRoot: path.join(root, "executor"),
  };
  return { layout, store: new RunStore(layout), root };
}

function run(id: string, declaredChecks: RunRecord["declaredChecks"]): RunRecord {
  return { runId: id, status: "executed", declaredChecks };
}

const PASSING = { name: "ok", command: "exit 0", required: true };
const FAILING = { name: "bad", command: "exit 1", required: true };

test("a run whose declared checks pass publishes and exports evidence", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", [PASSING]));
    const verifier = new ProcessVerifier();

    const result = publish("r1", layout, { store, verifier });
    assert.equal(result.outcome, "published");
    assert.equal(store.get("r1")?.status, "published");

    const dest = path.join(root, "archive");
    exportEvidence("r1", layout, { store }, dest);
    assert.ok(existsSync(path.join(dest, "manifest.json")));
    assert.ok(existsSync(path.join(dest, "verification.json")));
    const record = JSON.parse(readFileSync(path.join(dest, "verification.json"), "utf8"));
    assert.equal(record.status, "passed");
    assert.equal(record.checks.length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a run with no checks fails closed as no_checks", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", []));
    assert.throws(
      () => publish("r1", layout, { store, verifier: new ProcessVerifier() }),
      (error: unknown) => error instanceof PublishError && error.failureClass === "no_checks",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a run whose required check fails refuses to publish", () => {
  const { layout, store, root } = fixture();
  try {
    store.put(run("r1", [FAILING]));
    assert.throws(
      () => publish("r1", layout, { store, verifier: new ProcessVerifier() }),
      (error: unknown) => error instanceof PublishError && error.failureClass === "verify_failed",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
