import assert from "node:assert/strict";
import { test } from "node:test";
import { SURFACE_PRECEDENCE, ScriptedSignalFeed, type FeedStep, type SignalObservation } from "../src/index.js";

function observation(name: string, verdict: SignalObservation["verdict"], seq: number, head = "head-1"): SignalObservation {
  return { surface: "check-run", name, head, verdict, seq };
}

test("SURFACE_PRECEDENCE orders check runs before statuses before reviews", () => {
  assert.deepEqual([...SURFACE_PRECEDENCE], ["check-run", "commit-status", "review"]);
});

test("the scripted feed replays each step's head and observation batch in order", () => {
  const steps: FeedStep[] = [
    { head: "head-1", emit: [observation("build", "pending", 1)] },
    { head: "head-1", emit: [observation("build", "success", 2)] },
    { head: "head-2", emit: [] },
  ];
  const feed = new ScriptedSignalFeed(steps);

  const first = feed.poll();
  assert.equal(first.head, "head-1");
  assert.deepEqual(first.observations, [observation("build", "pending", 1)]);

  const second = feed.poll();
  assert.equal(second.head, "head-1");
  assert.deepEqual(second.observations, [observation("build", "success", 2)]);

  const third = feed.poll();
  assert.equal(third.head, "head-2");
  assert.deepEqual(third.observations, []);
});

test("polls beyond the script report the last head with no new observations", () => {
  const feed = new ScriptedSignalFeed([{ head: "head-9", emit: [observation("build", "success", 1)] }]);

  feed.poll();
  const extra = feed.poll();
  assert.equal(extra.head, "head-9");
  assert.deepEqual(extra.observations, []);
  assert.equal(feed.poll().head, "head-9");
});

test("an empty script reports an empty head and no observations", () => {
  const feed = new ScriptedSignalFeed([]);
  const view = feed.poll();
  assert.equal(view.head, "");
  assert.deepEqual(view.observations, []);
});

test("the feed counts its polls", () => {
  const feed = new ScriptedSignalFeed([{ head: "head-1", emit: [] }]);
  assert.equal(feed.pollCount, 0);
  feed.poll();
  feed.poll();
  assert.equal(feed.pollCount, 2);
});

test("the feed hands out copies, not the scripted observation objects", () => {
  const emitted = observation("build", "pending", 1);
  const feed = new ScriptedSignalFeed([{ head: "head-1", emit: [emitted] }]);

  const view = feed.poll();
  const delivered = view.observations[0];
  assert.notEqual(delivered, emitted);
  assert.deepEqual(delivered, emitted);
});
