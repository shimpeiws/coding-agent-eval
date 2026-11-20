import type {
  LaunchResult,
  ReenqueueResult,
  RunRecord,
  Supervisor,
  SupervisorDeps,
} from "./types.js";

/**
 * Single defect: the proof boundary is correct but the fresh remote
 * launch skips the reset — the directive is issued and the incarnation
 * bumped, while carried attempts, the exhaustion flag and the
 * `attempts_reset` event are all left unset.
 */
export function createSupervisor(deps: SupervisorDeps): Supervisor {
  function proven(record: RunRecord): boolean {
    if (record.verdict !== "blocked_env") return false;
    if (record.envRetryExhausted) return true;
    return deps.envEvents
      .all()
      .some(
        (event) =>
          event.runId === record.runId &&
          event.kind === "exhausted" &&
          event.incarnation === record.incarnation,
      );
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
