import type { AttemptReport, AttemptRequest } from "./types.js";

// Single defect: refusal diagnostics are projected to the shared surface
// instead of staying run-local.
export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  const admission = request.admission.acquire(request.actor);
  if (admission === undefined) {
    const holder = request.admission.holder();
    request.surface.publish({
      kind: "signal",
      state: "error",
      detail: holder !== undefined ? `refused: held by ${holder}` : "refused",
    });
    return { outcome: "refused", reason: holder ?? "admission denied", writes: 0 };
  }
  let writes = 0;
  try {
    for (const write of request.plan.publications) {
      if (!admission.live()) {
        request.surface.publish({ kind: "signal", state: "error", detail: "lost admission" });
        return { outcome: "lost", writes };
      }
      request.surface.publish(write);
      writes += 1;
    }
    return { outcome: "published", writes };
  } finally {
    admission.release();
  }
}
