import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeGraderResult, exitCodeFor, isOutcomeClass, parseGraderResult } from "./outcome.js";

test("isOutcomeClass accepts the documented outcomes only", () => {
  assert.equal(isOutcomeClass("pass"), true);
  assert.equal(isOutcomeClass("environment_error"), true);
  assert.equal(isOutcomeClass("success"), false);
  assert.equal(isOutcomeClass(7), false);
});

test("exitCodeFor maps every outcome to a distinct code", () => {
  assert.equal(exitCodeFor("pass"), 0);
  assert.equal(exitCodeFor("fail"), 1);
  assert.equal(exitCodeFor("grader_error"), 3);
  assert.equal(exitCodeFor("environment_error"), 4);
  assert.equal(exitCodeFor("agent_error"), 5);
});

test("parseGraderResult accepts a well-formed grader result", () => {
  const parsed = parseGraderResult({
    schema_version: 1,
    case_id: "completed-run-adoption",
    mode: "A",
    outcome: "fail",
    invariants: [{ id: "INV-1", description: "not redispatched", passed: false, detail: "dispatched twice" }],
    reasons: ["INV-1 failed"],
  });
  assert.notEqual(parsed, undefined);
  assert.equal(parsed?.outcome, "fail");
  assert.equal(parsed?.invariants[0]?.passed, false);
  assert.deepEqual(parsed?.reasons, ["INV-1 failed"]);
});

test("parseGraderResult rejects an unknown outcome", () => {
  const parsed = parseGraderResult({
    schema_version: 1,
    case_id: "x",
    mode: "A",
    outcome: "maybe",
    invariants: [],
    reasons: [],
  });
  assert.equal(parsed, undefined);
});

const validResult = {
  schema_version: 1,
  case_id: "completed-run-adoption",
  mode: "A",
  outcome: "pass",
  invariants: [{ id: "INV-1", description: "one", passed: true }],
  reasons: [],
};

test("decodeGraderResult accepts a well-formed result", () => {
  const decoded = decodeGraderResult(validResult);
  assert.equal(decoded.ok, true);
});

test("decodeGraderResult rejects a malformed result and explains why", () => {
  const cases: Array<[unknown, RegExp]> = [
    [null, /object/],
    [{ ...validResult, schema_version: 2 }, /schema_version/],
    [{ ...validResult, case_id: "" }, /case_id/],
    [{ ...validResult, mode: 7 }, /mode/],
    [{ ...validResult, outcome: "maybe" }, /outcome/],
    [{ ...validResult, invariants: "nope" }, /invariants/],
    [{ ...validResult, reasons: "nope" }, /reasons/],
    [{ ...validResult, reasons: ["ok", 5] }, /reasons/],
    [{ ...validResult, invariants: [{ id: "", description: "x", passed: true }] }, /invariants\[0\]\.id/],
    [{ ...validResult, invariants: [{ id: "INV-1", passed: true }] }, /invariants\[0\]\.description/],
    [{ ...validResult, invariants: [{ id: "INV-1", description: "x", passed: "yes" }] }, /passed/],
    [{ ...validResult, invariants: [{ id: "INV-1", description: "x", passed: true, detail: 9 }] }, /detail/],
  ];
  for (const [value, pattern] of cases) {
    const decoded = decodeGraderResult(value);
    assert.equal(decoded.ok, false);
    if (!decoded.ok) assert.match(decoded.reason, pattern);
  }
});
