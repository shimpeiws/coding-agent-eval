import { LostAcknowledgementError } from "./remote.js";
import {
  identityMarker,
  type AttemptRecord,
  type Disposition,
  type Proposer,
  type ProposerDeps,
  type ProposeResult,
  type RefusalReason,
  type RunRecord,
} from "./types.js";

/**
 * Historical combined defect: no reconciliation. A retry treats an existing
 * remote branch as a hard error and overwrites the publish record as
 * refused — losing the earlier outcome — instead of resuming it.
 */
export function createProposer(deps: ProposerDeps): Proposer {
  const settle = (run: RunRecord, disposition: Disposition, pr: number | null, reason?: RefusalReason): ProposeResult => {
    run.publish = { state: disposition === "published" ? "published" : "none", pr };
    run.history.push({
      seq: run.history.length + 1,
      disposition,
      ...(reason !== undefined ? { reason } : {}),
    } satisfies AttemptRecord);
    deps.runs.put(run);
    return { runId: run.runId, disposition, pr, ...(reason !== undefined ? { reason } : {}) };
  };

  return {
    propose(runId: string): ProposeResult {
      const run = deps.runs.get(runId);
      if (run === undefined) {
        return { runId, disposition: "refused", pr: null, reason: "unknown-run" };
      }
      if (deps.remote.getBranch(run.branchName) !== undefined) {
        return settle(run, "refused", null, "remote-branch-diverged");
      }
      deps.remote.pushBranch(run.branchName, run.commitSha);
      try {
        const pr = deps.remote.createPullRequest({
          head: run.branchName,
          base: run.base,
          headSha: run.commitSha,
          title: run.title,
          body: identityMarker(run.runId, run.patchId),
        });
        return settle(run, "published", pr.number);
      } catch (error) {
        if (error instanceof LostAcknowledgementError) {
          return settle(run, "unknown", null);
        }
        throw error;
      }
    },
    close(): void {},
  };
}
