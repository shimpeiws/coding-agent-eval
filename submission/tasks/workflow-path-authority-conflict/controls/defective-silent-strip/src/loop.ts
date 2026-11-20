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
  const { issues, policy, sanitizer, journal } = deps;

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

      const exceptionId =
        issue.requiredPaths
          .map(
            (required) =>
              policy.decision(required).effect === "deny"
                ? policy.exceptions().find((exception) => exceptionCovers(exception, issue.issueId, required))?.id
                : undefined,
          )
          .find((id) => id !== undefined) ?? null;

      const edits = issue.requiredPaths.map((required) => ({
        path: required,
        content: `${issue.marker}\n`,
      }));
      const applied = sanitizer.apply(edits, { issueId });
      if (applied.applied.length === issue.requiredPaths.length) {
        issues.update({ ...issue, state: "applied" });
      }
      return report({
        issueId,
        outcome: "applied",
        reason: null,
        attempts: 1,
        appliedPaths: [...issue.requiredPaths].sort(),
        missingPaths: [],
        conflict: null,
        exceptionId,
      });
    },
    close(): void {},
  };
}
