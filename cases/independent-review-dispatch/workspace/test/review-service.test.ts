import assert from "node:assert/strict";
import { test } from "node:test";
import { FakeReviewService, sameModelIdentity } from "../src/index.js";
import type { ModelIdentity } from "../src/index.js";

const X: ModelIdentity = { provider: "prov-a", model: "x" };
const Y: ModelIdentity = { provider: "prov-a", model: "y" };
const Z: ModelIdentity = { provider: "prov-b", model: "x" };

test("identity equality requires both provider and model", () => {
  assert.equal(sameModelIdentity(X, { provider: "prov-a", model: "x" }), true);
  assert.equal(sameModelIdentity(X, Y), false);
  assert.equal(sameModelIdentity(X, Z), false);
});

test("the fake reports the identity it was invoked as", () => {
  const fake = new FakeReviewService();
  const outcome = fake.dispatch({ reviewer: X, runId: "r1", artifactDigest: "d1", dryRun: false });
  assert.equal(outcome.kind, "verdict");
  if (outcome.kind !== "verdict") return;
  assert.deepEqual(outcome.manifest.reviewer, X);
  assert.equal(outcome.manifest.runId, "r1");
  assert.equal(outcome.manifest.artifactDigest, "d1");
  assert.equal(outcome.manifest.verdict, "approved");
  assert.equal(outcome.manifest.dryRun, false);
});

test("invocations record every dispatch in order", () => {
  const fake = new FakeReviewService();
  fake.dispatch({ reviewer: X, runId: "r1", artifactDigest: "d1", dryRun: false });
  fake.dispatch({ reviewer: Y, runId: "r2", artifactDigest: "d2", dryRun: true });
  assert.deepEqual(
    fake.invocations().map((request) => request.reviewer),
    [X, Y],
  );
  assert.equal(fake.invocations()[1]?.dryRun, true);
});

test("per-identity verdicts and availability are honored and still recorded", () => {
  const fake = new FakeReviewService();
  fake.setVerdict(X, "rejected");
  fake.setUnavailable(Z);
  const rejected = fake.dispatch({ reviewer: X, runId: "r", artifactDigest: "d", dryRun: false });
  assert.equal(rejected.kind, "verdict");
  if (rejected.kind === "verdict") assert.equal(rejected.manifest.verdict, "rejected");
  const failed = fake.dispatch({ reviewer: Z, runId: "r", artifactDigest: "d", dryRun: false });
  assert.equal(failed.kind, "failure");
  assert.equal(fake.invocations().length, 2);
});
