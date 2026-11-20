import test from "node:test";
import assert from "node:assert/strict";
import { commitSha } from "../src/ports.js";

void test("commitSha is deterministic and provenance-sensitive", () => {
  const tree = { "src/a.ts": "x" };
  const a = commitSha("base", "m", tree, { agentId: "w", ticketId: "t1" });
  const b = commitSha("base", "m", tree, { agentId: "w", ticketId: "t1" });
  const c = commitSha("base", "m", tree, { agentId: "w", ticketId: "t2" });
  const d = commitSha("base", "m", tree, null);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
});

void test("commitSha is content-order independent", () => {
  const t1 = { "a/x": "1", "b/y": "2" };
  const t2 = { "b/y": "2", "a/x": "1" };
  assert.equal(
    commitSha("p", "m", t1, null),
    commitSha("p", "m", t2, null),
  );
});
