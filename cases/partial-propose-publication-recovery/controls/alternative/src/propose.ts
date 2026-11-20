import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { LostAcknowledgementError } from "./remote.js";
import {
  hasIdentityMarker,
  identityMarker,
  type Disposition,
  type Proposer,
  type ProposerDeps,
  type ProposeResult,
  type RefusalReason,
  type RemotePullRequest,
  type RunRecord,
} from "./types.js";

/**
 * Alternative: reconciliation-report driven. Instead of the reference's
 * early-return procedure, a pure `assess` folds remote view + local record
 * into one `Plan`, then a single `apply` performs every effect. Decision
 * and mutation live in separate functions.
 */

type Plan =
  | { kind: "report"; disposition: Disposition; pr: number | null; reason?: RefusalReason }
  | { kind: "publish-via-create" }
  | { kind: "publish-via-push-and-create" };

interface RemoteView {
  branchHead: string | undefined;
  openPrs: RemotePullRequest[];
}

function view(deps: ProposerDeps, run: RunRecord): RemoteView {
  return {
    branchHead: deps.remote.getBranch(run.branchName)?.head,
    openPrs: deps.remote.findPullRequestsByHead(run.branchName),
  };
}

function matches(run: RunRecord, pr: RemotePullRequest): boolean {
  return (
    pr.state === "open" &&
    pr.head === run.branchName &&
    pr.headSha === run.commitSha &&
    hasIdentityMarker(pr.body, run.runId, run.patchId)
  );
}

function assess(run: RunRecord, remote: RemoteView, recorded: RemotePullRequest | undefined): Plan {
  if (run.publish.state === "published" && run.publish.pr !== null) {
    return recorded !== undefined && matches(run, recorded)
      ? { kind: "report", disposition: "published", pr: recorded.number }
      : { kind: "report", disposition: "refused", pr: null, reason: "published-record-diverged" };
  }
  const candidate = remote.openPrs[0];
  if (candidate !== undefined) {
    return matches(run, candidate)
      ? { kind: "report", disposition: "adopted", pr: candidate.number }
      : { kind: "report", disposition: "refused", pr: null, reason: "foreign-pull-request" };
  }
  if (remote.branchHead !== undefined && remote.branchHead !== run.commitSha) {
    return { kind: "report", disposition: "refused", pr: null, reason: "remote-branch-diverged" };
  }
  return remote.branchHead === undefined ? { kind: "publish-via-push-and-create" } : { kind: "publish-via-create" };
}

/**
 * The alternative derives its outcome from a workDir-resident intent log:
 * every assessment is appended to `<workDir>/intents.json` before the plan
 * is applied, so the decision trail is durable even when a create ack is
 * lost mid-plan.
 */
export function createProposer(deps: ProposerDeps): Proposer {
  const intentFile = path.join(deps.paths.workDir, "intents.json");

  const persistIntent = (run: RunRecord, plan: Plan): void => {
    let intents: unknown[] = [];
    try {
      intents = JSON.parse(readFileSync(intentFile, "utf8")) as unknown[];
    } catch {
      intents = [];
    }
    intents.push({ runId: run.runId, seq: intents.length + 1, plan });
    mkdirSync(deps.paths.workDir, { recursive: true });
    writeFileSync(intentFile, `${JSON.stringify(intents, null, 2)}\n`, "utf8");
  };

  const record = (run: RunRecord, disposition: Disposition, pr: number | null, reason?: RefusalReason): ProposeResult => {
    if (disposition === "published" || disposition === "adopted") {
      run.publish = { state: "published", pr };
    } else if (disposition === "unknown") {
      run.publish = { state: "unknown", pr: null };
    }
    run.history.push({ seq: run.history.length + 1, disposition, ...(reason !== undefined ? { reason } : {}) });
    deps.runs.put(run);
    return { runId: run.runId, disposition, pr, ...(reason !== undefined ? { reason } : {}) };
  };

  return {
    propose(runId: string): ProposeResult {
      const run = deps.runs.get(runId);
      if (run === undefined) {
        return { runId, disposition: "refused", pr: null, reason: "unknown-run" };
      }
      const remote = view(deps, run);
      const recorded =
        run.publish.pr === null ? undefined : deps.remote.getPullRequest(run.publish.pr);
      const plan = assess(run, remote, recorded);
      persistIntent(run, plan);

      if (plan.kind === "report") {
        return record(run, plan.disposition, plan.pr, plan.reason);
      }
      if (plan.kind === "publish-via-push-and-create") {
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
        return record(run, "published", pr.number);
      } catch (error) {
        if (error instanceof LostAcknowledgementError) {
          return record(run, "unknown", null);
        }
        throw error;
      }
    },
    close(): void {},
  };
}
