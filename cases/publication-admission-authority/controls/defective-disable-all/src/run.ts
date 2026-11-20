import type { AttemptReport, AttemptRequest } from "./types.js";

// Single defect: every attempt refuses — legitimate publication never happens.
export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  request.diagnostics.record({ kind: "refused", detail: "publication disabled" });
  return { outcome: "refused", reason: "publication disabled", writes: 0 };
}
