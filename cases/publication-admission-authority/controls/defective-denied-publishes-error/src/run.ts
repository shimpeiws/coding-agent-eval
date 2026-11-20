import type { AttemptReport, AttemptRequest } from "./types.js";

// Single defect: a denied run projects its own error onto the shared surface.
export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  const admission = request.admission.acquire(request.actor);
  if (admission === undefined) {
    request.surface.publish({ kind: "signal", state: "error", detail: "run could not start" });
    request.diagnostics.record({ kind: "refused", detail: "admission denied" });
    return { outcome: "refused", reason: request.admission.holder() ?? "admission denied", writes: 1 };
  }
  let writes = 0;
  try {
    for (const write of request.plan.publications) {
      if (!admission.live()) {
        request.diagnostics.record({ kind: "lost", detail: "admission revoked" });
        return { outcome: "lost", writes };
      }
      request.surface.publish(write);
      writes += 1;
    }
    request.diagnostics.record({ kind: "published", detail: "done" });
    return { outcome: "published", writes };
  } finally {
    admission.release();
  }
}
