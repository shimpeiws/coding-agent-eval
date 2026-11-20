import type {
  LaunchResult,
  ReenqueueResult,
  RunRecord,
  Supervisor,
  SupervisorDeps,
} from "./types.js";

/**
 * Historical combined defect. The guard treats any consumed retry — a
 * nonzero `envRetryAttempts` or any env-side event — as exhaustion
 * proof, so a worker-controlled fix_env verdict after one transient
 * failure authorizes re-enqueue. The remote launch path also skips the
 * attempts reset: it emits the directive and bumps the incarnation but
 * leaves the carried counters and markers in place.
 */
export function createSupervisor(deps: SupervisorDeps): Supervisor {
  function proven(record: RunRecord): boolean {
    if (record.envRetryAttempts > 0) return true;
    return deps.envEvents.all().some((event) => event.runId === record.runId);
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
    deps.runs.update(runId, { incarnation, phase: "remote" });
    deps.provisioner.launch({ runId, incarnation });
    return { runId, incarnation, launched: true };
  }

  return {
    decideReenqueue,
    launchRemote,
    close() {},
  };
}
