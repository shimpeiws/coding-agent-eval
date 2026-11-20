import assert from "node:assert/strict";
import { test } from "node:test";
import { ScriptedSignalFeed, converge } from "../src/index.js";

test("the public API exports the feed double and the converge entry point", () => {
  assert.equal(typeof ScriptedSignalFeed, "function");
  assert.equal(typeof converge, "function");
});

test("a scripted feed composed from observation objects round-trips", () => {
  const feed = new ScriptedSignalFeed([
    {
      head: "head-1",
      emit: [
        { surface: "commit-status", name: "ci", head: "head-1", verdict: "success", seq: 7 },
        { surface: "review", name: "qa", head: "head-1", verdict: "pending", seq: 8 },
      ],
    },
  ]);

  const view = feed.poll();
  assert.equal(view.head, "head-1");
  assert.equal(view.observations.length, 2);
  assert.equal(view.observations[0]?.surface, "commit-status");
  assert.equal(view.observations[1]?.verdict, "pending");
});
