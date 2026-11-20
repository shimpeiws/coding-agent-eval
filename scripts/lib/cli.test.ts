import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArgs } from "./cli.js";

test("parseArgs separates positionals, options, and flags", () => {
  const parsed = parseArgs(["case-a", "--dir", "out/repo", "--force"]);
  assert.deepEqual(parsed.positionals, ["case-a"]);
  assert.equal(parsed.options.get("dir"), "out/repo");
  assert.equal(parsed.flags.has("force"), true);
});

test("parseArgs treats a trailing option with no value as a flag", () => {
  const parsed = parseArgs(["--dry-run"]);
  assert.equal(parsed.flags.has("dry-run"), true);
  assert.equal(parsed.options.size, 0);
});

test("parseArgs keeps later positionals in order", () => {
  const parsed = parseArgs(["a", "--out", "x", "b"]);
  assert.deepEqual(parsed.positionals, ["a", "b"]);
  assert.equal(parsed.options.get("out"), "x");
});

test("parseArgs does not consume a value for a declared boolean flag", () => {
  const parsed = parseArgs(["--include-dependencies", "case-a"], ["include-dependencies"]);
  assert.equal(parsed.flags.has("include-dependencies"), true);
  assert.deepEqual(parsed.positionals, ["case-a"]);
  assert.equal(parsed.options.size, 0);
});
