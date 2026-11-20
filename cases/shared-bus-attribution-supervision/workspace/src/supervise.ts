import type { SupervisorPorts } from "./ports.js";
import type { Job, RunReport } from "./types.js";

/**
 * Supervise the job's session on the shared bus.
 *
 * Creates the session, confirms the stream subscription is `ready`, and
 * only then dispatches the prompt. Attributes session events to the job
 * only when every defined session reference in the event is non-empty
 * and equals the supervised session. Completes on the session's stream
 * terminal, or on an `idle` status observed while the stream is healthy.
 * After session creation every failure path attempts an abort of the
 * supervised session and records the attempt and its outcome before
 * finishing. Only the session's own `step-finish` events consume the
 * step budget.
 */
export function run(_job: Job, _ports: SupervisorPorts): RunReport {
  throw new Error("run is not implemented");
}
