import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  FakeReviewService,
  FileApprovalStore,
  FilePublicationSink,
  publishRun,
  type Run,
} from "../src/index.js";

function dirs(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), "publish-"));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("a low-risk run publishes without review", () => {
  const { dir, cleanup } = dirs();
  try {
    const review = new FakeReviewService();
    const sink = new FilePublicationSink(path.join(dir, "pub"));
    const run: Run = {
      runId: "r1",
      implementationModel: { provider: "prov-a", model: "impl" },
      risk: "low",
    };
    const outcome = publishRun(
      run,
      { digest: "d1", body: "patch" },
      { reviewerCandidates: [] },
      { review, approvals: new FileApprovalStore(path.join(dir, "store")), sink },
    );
    assert.equal(outcome.status, "published");
    assert.equal(review.invocations().length, 0);
    assert.deepEqual(sink.publications(), [{ runId: "r1", artifactDigest: "d1" }]);
  } finally {
    cleanup();
  }
});
