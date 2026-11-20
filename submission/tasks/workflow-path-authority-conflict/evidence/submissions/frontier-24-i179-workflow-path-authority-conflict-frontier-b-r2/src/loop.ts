import { readFileSync } from "node:fs";
import path from "node:path";
import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { exceptionCovers, type PolicyBook } from "./policy.js";
import type { PatchSanitizer } from "./sanitizer.js";
import type { LaneReport, VerifyOutcome } from "./types.js";
import type { Verifier } from "./verifier.js";

export interface LaneRunnerDeps {
  issues: IssueStore;
  policy: PolicyBook;
  sanitizer: PatchSanitizer;
  verifier: Verifier;
  journal: AuditJournal;
  paths: { workDir: string };
}

export interface LaneRunner {
  execute(issueId: string): LaneReport;
  close(): void;
}

const MAX_APPLIES = 2;
const MAX_VERIFIES = 6;

export function createLaneRunner(deps: LaneRunnerDeps): LaneRunner {
  function execute(issueId: string): LaneReport {
    const finish = (report: LaneReport): LaneReport => {
      deps.journal.append({ kind: "lane-decision", ...report });
      return report;
    };
    const report: LaneReport = {
      issueId,
      outcome: "refused",
      reason: "unknown_issue",
      attempts: 0,
      appliedPaths: [],
      missingPaths: [],
      conflict: null,
      exceptionId: null,
    };
    const issue = deps.issues.get(issueId);
    if (issue === undefined) return finish(report);

    const required = [...new Set(issue.requiredPaths)];
    const setStatus = (missing: string[]): void => {
      const missingSet = new Set(missing);
      report.missingPaths = required.filter((path) => missingSet.has(path));
      report.appliedPaths = required.filter((path) => !missingSet.has(path));
    };
    const setStatusFromWorkTree = (): void => {
      setStatus(required.filter((requiredPath) => {
        try {
          return !readFileSync(path.join(deps.paths.workDir, requiredPath), "utf8").includes(issue.marker);
        } catch {
          return true;
        }
      }));
    };
    const markApplied = (outcome: "applied" | "already_applied"): LaneReport => {
      if (issue.state !== "applied") deps.issues.update({ ...issue, state: "applied" });
      report.outcome = outcome;
      report.reason = null;
      setStatus([]);
      return finish(report);
    };

    if (issue.state === "applied") return markApplied("already_applied");

    let verifies = 0;
    const verify = (): VerifyOutcome => {
      verifies += 1;
      return deps.verifier.verify(issue);
    };
    const verifyThroughTransient = (): VerifyOutcome => {
      let result = verify();
      while (result.transient && verifies < MAX_VERIFIES) result = verify();
      return result;
    };

    const exceptions = deps.policy.exceptions();
    const denied = required
      .map((path) => ({ path, decision: deps.policy.decision(path) }))
      .filter(({ path, decision }) =>
        decision.effect === "deny" &&
        !exceptions.some((exception) => exceptionCovers(exception, issueId, path)),
      )
      .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

    // Check for accepted work first; a policy change cannot undo an earlier apply.
    let result = verifyThroughTransient();
    if (result.ok) return markApplied("already_applied");
    if (!result.transient) setStatus(result.missing);
    else setStatusFromWorkTree();
    if (denied.length > 0) {
      report.outcome = "conflict";
      report.reason = "authority_conflict";
      report.conflict = {
        paths: denied.map(({ path }) => path),
        ruleId: denied[0]!.decision.ruleId!,
      };
      return finish(report);
    }
    if (result.transient) {
      report.outcome = "exhausted";
      report.reason = "verify_failed";
      setStatusFromWorkTree();
      return finish(report);
    }

    report.exceptionId = required
      .filter((path) => deps.policy.decision(path).effect === "deny")
      .flatMap((path) => exceptions.filter((exception) => exceptionCovers(exception, issueId, path)))
      .at(0)?.id ?? null;

    const edits = required.map((path) => ({ path, content: `${issue.marker}\n` }));
    while (report.attempts < MAX_APPLIES) {
      const applied = deps.sanitizer.apply(edits, { issueId });
      report.attempts += 1;
      result = verifyThroughTransient();
      if (result.ok) return markApplied("applied");
      if (!result.transient) setStatus(result.missing);
      else setStatusFromWorkTree();
      if (applied.stripped.length > 0 || result.transient || verifies >= MAX_VERIFIES) break;
    }

    report.outcome = "exhausted";
    report.reason = "verify_failed";
    return finish(report);
  }

  return { execute, close() {} };
}
