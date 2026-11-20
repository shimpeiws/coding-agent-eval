import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { repoRoot } from "./paths.js";

/**
 * Regression coverage for the packaged `tools/run-controls.sh`: it must
 * reject a control whose outcome matches EXPECTATIONS.json but whose
 * failed-invariant set does not — a defective control that fails for an
 * unrelated reason is not a valid reproduction. The packaged grader is
 * stubbed so the test runs in milliseconds: the stub reads a FAILED.txt
 * marker the control overlay drops into the workspace and reports those
 * ids as failed invariants.
 */

const RUN_CONTROLS = path.join(repoRoot(), "submission", "tools", "run-controls.sh");

const STUB_GRADE = `#!/bin/sh
ws="$2"; report="$3"
invs=""
outcome=pass
if [ -f "$ws/FAILED.txt" ]; then
  outcome=fail
  while IFS= read -r id; do
    [ -n "$id" ] && invs="$invs{\\"id\\":\\"$id\\",\\"passed\\":false},"
  done < "$ws/FAILED.txt"
fi
printf '{"outcome":"%s","invariants":[%s]}\\n' "$outcome" "\${invs%,}" > "$report"
echo "outcome: $outcome"
`;

interface FakeControl {
  /** Invariant ids the stub grader reports as failed; empty = passes. */
  actualFailed: string[];
  /** Recorded expectation written into EXPECTATIONS.json. */
  expect: "pass" | "fail";
  expectedFailed: string[];
}

function withFakePackage(controls: Record<string, FakeControl>, run: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "run-controls-"));
  try {
    mkdirSync(path.join(dir, "tools"), { recursive: true });
    copyFileSync(RUN_CONTROLS, path.join(dir, "tools", "run-controls.sh"));
    writeFileSync(path.join(dir, "tools", "grade.sh"), STUB_GRADE);
    const taskDir = path.join(dir, "tasks", "fake");
    mkdirSync(taskDir, { recursive: true });
    writeFileSync(path.join(dir, "tasks", "README.md"), "index of staged tasks\n");
    mkdirSync(path.join(taskDir, "task"), { recursive: true });
    writeFileSync(path.join(taskDir, "task", "index.ts"), "export {};\n");
    const recorded: Record<string, { expect: string; outcome: string; failed_invariants: string[] }> = {};
    for (const [name, control] of Object.entries(controls)) {
      const controlDir = path.join(taskDir, "controls", name);
      mkdirSync(controlDir, { recursive: true });
      writeFileSync(path.join(controlDir, "patch.ts"), "patch\n");
      if (control.actualFailed.length > 0) {
        writeFileSync(path.join(controlDir, "FAILED.txt"), `${control.actualFailed.join("\n")}\n`);
      }
      recorded[name] = {
        expect: control.expect,
        outcome: control.expect,
        failed_invariants: control.expectedFailed,
      };
    }
    writeFileSync(
      path.join(taskDir, "controls", "EXPECTATIONS.json"),
      `${JSON.stringify({ schema_version: 1, case: "fake", controls: recorded }, null, 2)}\n`,
    );
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runControls(dir: string): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("sh", [path.join(dir, "tools", "run-controls.sh"), "all"], { encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("run-controls.sh accepts controls whose outcome and invariant signature match", () => {
  withFakePackage(
    {
      reference: { actualFailed: [], expect: "pass", expectedFailed: [] },
      // Recorded order differs from the order the grader reports — the
      // comparison must be order-insensitive.
      defective: { actualFailed: ["INV-3", "INV-1"], expect: "fail", expectedFailed: ["INV-1", "INV-3"] },
    },
    (dir) => {
      const result = runControls(dir);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /control reference -> pass .* ok/);
      assert.match(result.stdout, /control defective -> fail .* ok/);
      assert.match(result.stdout, /all controls match recorded expectations/);
    },
  );
});

test("run-controls.sh rejects an outcome-matching control with a wrong invariant signature", () => {
  withFakePackage(
    {
      reference: { actualFailed: [], expect: "pass", expectedFailed: [] },
      // Fails as expected — but for an unrelated invariant.
      "defective-wrong-reason": { actualFailed: ["INV-9"], expect: "fail", expectedFailed: ["INV-1"] },
      // Passes where a failure was recorded — still an outcome mismatch.
      "defective-passed": { actualFailed: [], expect: "fail", expectedFailed: ["INV-2"] },
    },
    (dir) => {
      const result = runControls(dir);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stdout, /control reference -> pass .* ok/);
      assert.match(result.stdout, /defective-wrong-reason -> fail outcome ok but failed invariants \[INV-9\] != expected \[INV-1\] SIGNATURE-MISMATCH/);
      assert.match(result.stdout, /defective-passed -> pass \(expected fail\) MISMATCH/);
    },
  );
});
