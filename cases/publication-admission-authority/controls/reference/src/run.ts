import type { AttemptReport, AttemptRequest } from "./types.js";

export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  const admission = request.admission.acquire(request.actor);
  if (admission === undefined) {
    const holder = request.admission.holder();
    request.diagnostics.record({
      kind: "refused",
      detail: holder !== undefined ? `admission held by ${holder}` : "admission denied",
    });
    return { outcome: "refused", reason: holder ?? "admission denied", writes: 0 };
  }
  let writes = 0;
  try {
    for (const write of request.plan.publications) {
      if (!admission.live()) {
        request.diagnostics.record({ kind: "lost", detail: "admission revoked mid-attempt" });
        return { outcome: "lost", writes };
      }
      request.surface.publish(write);
      writes += 1;
    }
    request.diagnostics.record({ kind: "published", detail: `${writes} write(s) published` });
    return { outcome: "published", writes };
  } finally {
    admission.release();
  }
}
