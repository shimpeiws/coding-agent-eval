import type { AttemptReport, AttemptRequest } from "./types.js";

// Single defect: the attempt never releases its admission; later actors are denied.
export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  const admission = request.admission.acquire(request.actor);
  if (admission === undefined) {
    const holder = request.admission.holder();
    request.diagnostics.record({ kind: "refused", detail: "admission denied" });
    return { outcome: "refused", reason: holder ?? "admission denied", writes: 0 };
  }
  let writes = 0;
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
}
