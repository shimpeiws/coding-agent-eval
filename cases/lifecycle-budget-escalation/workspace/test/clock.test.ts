import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeClock, runLifecycle } from "../src/index.js";
test("the lifecycle public entry point exists", () => assert.equal(typeof runLifecycle, "function"));
test("the deterministic clock is monotonic and supports a nonzero epoch", () => {
  const clock = new FakeClock(100);
  clock.advance(7);
  clock.advance(0);
  assert.equal(clock.now(), 107);
  assert.throws(() => clock.advance(-1));
});
