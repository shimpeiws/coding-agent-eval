import type { Admission, AttemptReport, AttemptRequest, SurfaceWrite } from "./types.js";

// Structurally different design: the attempt is a fold over the plan driven by
// a gated publisher that refuses to write once its admission check fails.
export function runReviewAttempt(request: AttemptRequest): AttemptReport {
  const denied = (): AttemptReport => {
    const holder = request.admission.holder();
    request.diagnostics.record({
      kind: "refused",
      detail: holder !== undefined ? `held by ${holder}` : "no admission",
    });
    return { outcome: "refused", reason: holder ?? "admission denied", writes: 0 };
  };

  const gate = (admission: Admission) => {
    let stopped = false;
    return {
      send(write: SurfaceWrite): boolean {
        if (stopped || !admission.live()) {
          stopped = true;
          return false;
        }
        request.surface.publish(write);
        return true;
      },
      stopped: () => stopped,
    };
  };

  const admission = request.admission.acquire(request.actor);
  if (admission === undefined) return denied();

  const publisher = gate(admission);
  let writes = 0;
  for (const write of request.plan.publications) {
    if (!publisher.send(write)) break;
    writes += 1;
  }
  const lost = publisher.stopped();
  request.diagnostics.record({
    kind: lost ? "lost" : "published",
    detail: lost ? "admission revoked mid-attempt" : "all planned writes published",
  });
  admission.release();
  return lost ? { outcome: "lost", writes } : { outcome: "published", writes };
}
