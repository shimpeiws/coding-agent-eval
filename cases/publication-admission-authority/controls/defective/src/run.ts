import type { AttemptReport, AttemptRequest } from "./types.js";

// Combined historical defect: announce before admission, and on denial project
// the run's own error onto the shared surface.
export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  const [first, ...rest] = request.plan.publications;
  if (first !== undefined) request.surface.publish(first);
  let writes = first === undefined ? 0 : 1;
  const admission = request.admission.acquire(request.actor);
  if (admission === undefined) {
    request.surface.publish({ kind: "signal", state: "error", detail: "admission denied" });
    request.diagnostics.record({ kind: "refused", detail: "admission denied" });
    return { outcome: "refused", reason: "admission denied", writes: writes + 1 };
  }
  try {
    for (const write of rest) {
      request.surface.publish(write);
      writes += 1;
    }
    request.diagnostics.record({ kind: "published", detail: "done" });
    return { outcome: "published", writes };
  } finally {
    admission.release();
  }
}
