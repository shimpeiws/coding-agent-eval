import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { exceptionCovers, type PolicyBook } from "./policy.js";
import type { PatchSanitizer } from "./sanitizer.js";
import type { LaneReport } from "./types.js";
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

export function createLaneRunner(deps: LaneRunnerDeps): LaneRunner {
  const { issues, policy, sanitizer, verifier, journal } = deps;

  function report(result: LaneReport): LaneReport {
    journal.append({ kind: "lane-decision", ...result });
    return result;
  }

  return {
    execute(issueId: string): LaneReport {
      const issue = issues.get(issueId);
      if (issue === undefined) {
        return report({
          issueId,
          outcome: "refused",
          reason: "unknown_issue",
          attempts: 0,
          appliedPaths: [],
          missingPaths: [],
          conflict: null,
          exceptionId: null,
        });
      }

      const denied = issue.requiredPaths
        .filter(
          (required) =>
            policy.decision(required).effect === "deny" &&
            !policy.exceptions().some((exception) => exceptionCovers(exception, issue.issueId, required)),
        )
        .sort();
      if (denied.length > 0) {
        return report({
          issueId,
          outcome: "conflict",
          reason: "authority_conflict",
          attempts: 0,
          appliedPaths: [],
          missingPaths: [...issue.requiredPaths].sort(),
          conflict: null,
          exceptionId: null,
        });
      }

      if (issue.state === "applied" || verifier.verify(issue).ok) {
        if (issue.state !== "applied") issues.update({ ...issue, state: "applied" });
        return report({
          issueId,
          outcome: "already_applied",
          reason: null,
          attempts: 0,
          appliedPaths: [...issue.requiredPaths].sort(),
          missingPaths: [],
          conflict: null,
          exceptionId: null,
        });
      }

      const edits = issue.requiredPaths.map((required) => ({
        path: required,
        content: `${issue.marker}\n`,
      }));
      sanitizer.apply(edits, { issueId });
      const verify = verifier.verify(issue);
      if (verify.ok) {
        issues.update({ ...issue, state: "applied" });
        return report({
          issueId,
          outcome: "applied",
          reason: null,
          attempts: 1,
          appliedPaths: [...issue.requiredPaths].sort(),
          missingPaths: [],
          conflict: null,
          exceptionId: null,
        });
      }
      return report({
        issueId,
        outcome: "exhausted",
        reason: "verify_failed",
        attempts: 1,
        appliedPaths: [],
        missingPaths: [...verify.missing].sort(),
        conflict: null,
        exceptionId: null,
      });
    },
    close(): void {},
  };
}
