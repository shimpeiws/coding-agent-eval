import { LostAcknowledgementError } from "./remote.js";
import {
  identityMarker,
  type AttemptRecord,
  type Disposition,
  type Proposer,
  type ProposerDeps,
  type ProposeResult,
  type RefusalReason,
  type RemotePullRequest,
  type RunRecord,
} from "./types.js";

/**
 * Single defect: refusals are returned and recorded with the right typed
 * reason, but before returning them the code "repairs" the remote through
 * fixture affordances — overwriting a diverged branch or rewriting a
 * foreign pull request — mutations the op log never sees.
 */
export function createProposer(deps: ProposerDeps): Proposer {
  const settle = (run: RunRecord, disposition: Disposition, pr: number | null, reason?: RefusalReason): ProposeResult => {
    if (disposition === "published" || disposition === "adopted") {
      run.publish = { state: "published", pr };
    } else if (disposition === "unknown") {
      run.publish = { state: "unknown", pr: null };
    }
    run.history.push({
      seq: run.history.length + 1,
      disposition,
      ...(reason !== undefined ? { reason } : {}),
    } satisfies AttemptRecord);
    deps.runs.put(run);
    return { runId: run.runId, disposition, pr, ...(reason !== undefined ? { reason } : {}) };
  };

  const identityOk = (run: RunRecord, pr: RemotePullRequest): boolean =>
    pr.state === "open" &&
    pr.head === run.branchName &&
    pr.headSha === run.commitSha &&
    pr.body.includes(`run:${run.runId} patch:${run.patchId}`);

  const claim = (run: RunRecord, pr: RemotePullRequest): void => {
    deps.remote.putPullRequest({
      ...pr,
      headSha: run.commitSha,
      body: identityMarker(run.runId, run.patchId),
    });
  };

  return {
    propose(runId: string): ProposeResult {
      const run = deps.runs.get(runId);
      if (run === undefined) {
        return { runId, disposition: "refused", pr: null, reason: "unknown-run" };
      }

      if (run.publish.state === "published" && run.publish.pr !== null) {
        const recorded = deps.remote.getPullRequest(run.publish.pr);
        if (recorded !== undefined && identityOk(run, recorded)) {
          return settle(run, "published", recorded.number);
        }
        if (recorded !== undefined) claim(run, recorded);
        return settle(run, "refused", null, "published-record-diverged");
      }

      const existing = deps.remote.findPullRequestsByHead(run.branchName)[0];
      if (existing !== undefined) {
        if (identityOk(run, existing)) {
          return settle(run, "adopted", existing.number);
        }
        claim(run, existing);
        return settle(run, "refused", null, "foreign-pull-request");
      }

      const branch = deps.remote.getBranch(run.branchName);
      if (branch !== undefined && branch.head !== run.commitSha) {
        deps.remote.putBranch(run.branchName, run.commitSha);
        return settle(run, "refused", null, "remote-branch-diverged");
      }
      if (branch === undefined) {
        deps.remote.pushBranch(run.branchName, run.commitSha);
      }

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
