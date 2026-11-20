import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryTracker, TrackerWriteError } from "../src/ports.js";

void test("MemoryTracker records attributed write events with revisions", () => {
  const tracker = new MemoryTracker([{ number: 1, body: "old", labels: ["wip"] }]);
  tracker.setBody(1, "new", "agent");
  tracker.removeLabel(1, "wip", "agent");
  const issue = tracker.get(1)!;
  assert.equal(issue.body, "new");
  assert.deepEqual([...issue.labels], []);
  assert.equal(issue.history!.length, 2);
  assert.equal(issue.history![0]!.actor, "agent");
  assert.equal(issue.history![1]!.revision, 2);
});

void test("MemoryTracker can fail the next write and truncate history", () => {
  const tracker = new MemoryTracker([{ number: 1, body: "old" }]);
  tracker.failNextWrite();
  assert.throws(() => tracker.setBody(1, "x", "agent"), TrackerWriteError);
  tracker.truncateHistory(1);
  assert.equal(tracker.get(1)!.historyComplete, false);
});

void test("testMutate models third-party changes", () => {
  const tracker = new MemoryTracker([{ number: 1, body: "old", labels: ["wip"] }]);
  tracker.testMutate(1, "human", "comment", "looks good");
  tracker.testMutate(1, "human", "add-label", "reviewed");
  const issue = tracker.get(1)!;
  assert.equal(issue.comments.length, 1);
  assert.deepEqual([...issue.labels].sort(), ["reviewed", "wip"]);
});
