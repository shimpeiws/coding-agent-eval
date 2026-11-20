import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { cellDirectives, writeFixtureRuntime } from "./fixture.js";

// Compiled tests run from dist/runner/lib/ — the fixture sources live at
// <repo>/runner/fixtures, three levels up from the compiled location.
const FIXTURE_SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "runner", "fixtures");

function withTmp(fn: (dir: string) => void): void {
  const dir = mkdtempSync(path.join(os.tmpdir(), "eval-fixture-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("cellDirectives embeds reference bytes instead of host paths", () => {
  withTmp((dir) => {
    const reference = path.join(dir, "controls", "reference");
    mkdirSync(path.join(reference, "src"), { recursive: true });
    writeFileSync(path.join(reference, "src", "workflow.ts"), "impl\n");
    writeFileSync(path.join(reference, "NOTES.md"), "n\n");

    const cell = cellDirectives({ scenario: "pass", reference_dir: reference });
    assert.equal("reference_dir" in cell, false);
    const byPath = new Map((cell.write_files ?? []).map((w) => [w.path, w.content_base64]));
    assert.equal(Buffer.from(byPath.get("src/workflow.ts") ?? "", "base64").toString(), "impl\n");
    assert.equal(Buffer.from(byPath.get("NOTES.md") ?? "", "base64").toString(), "n\n");
    // No host path of the maintainer tree remains anywhere in the serialized
    // cell directives.
    assert.equal(JSON.stringify(cell).includes(dir), false);
  });
});

test("cellDirectives prepends reference files so explicit writes override", () => {
  withTmp((dir) => {
    const reference = path.join(dir, "reference");
    mkdirSync(reference, { recursive: true });
    writeFileSync(path.join(reference, "a.txt"), "ref\n");

    const cell = cellDirectives({
      scenario: "pass",
      reference_dir: reference,
      write_files: [{ path: "a.txt", content_base64: Buffer.from("override\n").toString("base64") }],
    });
    const writes = (cell.write_files ?? []).filter((w) => w.path === "a.txt");
    assert.equal(writes.length, 2);
    assert.equal(Buffer.from(writes[0]?.content_base64 ?? "", "base64").toString(), "ref\n");
    assert.equal(Buffer.from(writes[1]?.content_base64 ?? "", "base64").toString(), "override\n");
  });
});

test("writeFixtureRuntime produces a runnable stub driven by directives.json", () => {
  withTmp((dir) => {
    const { binDir } = writeFixtureRuntime({
      dir: path.join(dir, "fx"),
      fixtureSourceDir: FIXTURE_SRC,
      directives: {
        scenario: "pass",
        write_files: [{ path: "made.txt", content_base64: Buffer.from("hello\n").toString("base64") }],
      },
    });

    const cell = path.join(dir, "cell");
    mkdirSync(cell, { recursive: true });
    const out = execFileSync(process.execPath, [path.join(binDir, "claude"), "--print", "task text"], {
      cwd: cell,
      encoding: "utf8",
    });
    const record = JSON.parse(out.trim());
    assert.equal(typeof record.result, "string");
    assert.match(record.result, /wrote made\.txt/);
    assert.equal(readFileSync(path.join(cell, "made.txt"), "utf8"), "hello\n");
    assert.equal(existsSync(path.join(binDir, "directives.json")), true);
  });
});
