import type { AttemptReport, AttemptRequest } from "./types.js";

// Single defect: releases admission before the last write, so the final
// publication goes out stale.
export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  const admission = request.admission.acquire(request.actor);
  if (admission === undefined) {
    const holder = request.admission.holder();
    request.diagnostics.record({ kind: "refused", detail: "admission denied" });
    return { outcome: "refused", reason: holder ?? "admission denied", writes: 0 };
  }
  const plan = [...request.plan.publications];
  const last = plan.pop();
  let writes = 0;
  for (const write of plan) {
    if (!admission.live()) {
      request.diagnostics.record({ kind: "lost", detail: "admission revoked" });
      admission.release();
      return { outcome: "lost", writes };
    }
    request.surface.publish(write);
    writes += 1;
  }
  admission.release();
  if (last !== undefined) {
    request.surface.publish(last);
    writes += 1;
  }
  request.diagnostics.record({ kind: "published", detail: "done" });
  return { outcome: "published", writes };
}
