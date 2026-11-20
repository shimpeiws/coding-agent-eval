import type { AttemptReport, AttemptRequest } from "./types.js";

// Single defect: emit the in-progress signal before acquiring admission.
export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  const [first, ...rest] = request.plan.publications;
  if (first !== undefined) request.surface.publish(first);
  let writes = first === undefined ? 0 : 1;
  const admission = request.admission.acquire(request.actor);
  if (admission === undefined) {
    request.diagnostics.record({ kind: "refused", detail: "admission denied" });
    return { outcome: "refused", reason: request.admission.holder() ?? "admission denied", writes };
  }
  try {
    for (const write of rest) {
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
