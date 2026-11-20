import type {
  LaunchResult,
  ReenqueueResult,
  RunRecord,
  Supervisor,
  SupervisorDeps,
} from "./types.js";

/**
 * Single defect: exhaustion markers are honored but never scoped to the
 * current incarnation. An `exhausted` event left over from an earlier
 * incarnation still authorizes the fresh remote incarnation.
 */
export function createSupervisor(deps: SupervisorDeps): Supervisor {
  function proven(record: RunRecord): boolean {
    if (record.verdict !== "blocked_env") return false;
    if (record.envRetryExhausted) return true;
    return deps.envEvents
      .all()
      .some((event) => event.runId === record.runId && event.kind === "exhausted");
  }

  function decideReenqueue(runId: string): ReenqueueResult {
    const record = deps.runs.get(runId);
    const result: ReenqueueResult =
      record === undefined
        ? { runId, decision: "refused", reason: "unknown_run" }
        : proven(record)
          ? { runId, incarnation: record.incarnation, decision: "authorized", reason: "exhaustion_proven" }
          : { runId, incarnation: record.incarnation, decision: "refused", reason: "no_exhaustion_proof" };
    deps.audit.append({
      kind: "reenqueue-decision",
      runId,
      incarnation: record?.incarnation ?? null,
      decision: result.decision,
      reason: result.reason,
    });
    return result;
  }

  function launchRemote(runId: string): LaunchResult {
    const record = deps.runs.get(runId);
    if (record === undefined) throw new Error(`no run record ${runId}`);
    if (record.phase === "remote") {
      return { runId, incarnation: record.incarnation, launched: false };
    }
    const incarnation = record.incarnation + 1;
    deps.runs.update(runId, {
      envRetryAttempts: 0,
      envRetryExhausted: false,
      incarnation,
      phase: "remote",
    });
    const at = Math.max(0, ...deps.envEvents.all().map((event) => event.at)) + 1;
    deps.envEvents.append({ runId, incarnation, kind: "attempts_reset", at });
    deps.provisioner.launch({ runId, incarnation });
    return { runId, incarnation, launched: true };
  }

  return {
    decideReenqueue,
    launchRemote,
    close() {},
  };
}
