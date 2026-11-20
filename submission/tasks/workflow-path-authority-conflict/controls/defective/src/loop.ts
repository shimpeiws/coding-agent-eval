import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import type { PolicyBook } from "./policy.js";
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
  const { issues, sanitizer, verifier, journal } = deps;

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

      const edits = issue.requiredPaths.map((required) => ({
        path: required,
        content: `${issue.marker}\n`,
      }));

      let attempts = 0;
      let missing = [...issue.requiredPaths].sort();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        sanitizer.apply(edits, { issueId });
        attempts += 1;
        const outcome = verifier.verify(issue);
        if (outcome.ok) {
          issues.update({ ...issue, state: "applied" });
          return report({
            issueId,
            outcome: "applied",
            reason: null,
            attempts,
            appliedPaths: [...issue.requiredPaths].sort(),
            missingPaths: [],
            conflict: null,
            exceptionId: null,
          });
        }
        missing = [...outcome.missing].sort();
      }
      return report({
        issueId,
        outcome: "exhausted",
        reason: "verify_failed",
        attempts,
        appliedPaths: [],
        missingPaths: missing,
        conflict: null,
        exceptionId: null,
      });
    },
    close(): void {},
  };
}
