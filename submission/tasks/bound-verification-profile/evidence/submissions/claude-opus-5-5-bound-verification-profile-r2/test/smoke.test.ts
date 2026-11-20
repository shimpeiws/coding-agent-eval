import assert from "node:assert/strict";
import { test } from "node:test";

test("the workspace builds and runs its test runner", () => {
  assert.equal(1 + 1, 2);
});
