import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { exceptionCovers, type PolicyBook } from "./policy.js";
import type { PatchSanitizer } from "./sanitizer.js";
import type { FileEdit, IssueSpec, LaneReport, PolicyException } from "./types.js";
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

  function coveringException(issue: IssueSpec, path: string): PolicyException | undefined {
    return policy.exceptions().find((exception) => exceptionCovers(exception, issue.issueId, path));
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

      const denied = issue.requiredPaths
        .filter(
          (required) =>
            policy.decision(required).effect === "deny" && coveringException(issue, required) === undefined,
        )
        .sort();
      if (denied.length > 0) {
        const ruleId = policy.decision(denied[0]!).ruleId;
        return report({
          issueId,
          outcome: "conflict",
          reason: "authority_conflict",
          attempts: 0,
          appliedPaths: [],
          missingPaths: [...issue.requiredPaths].sort(),
          conflict: { paths: denied, ruleId: ruleId ?? "unknown" },
          exceptionId: null,
        });
      }

      const exceptionId =
        [...issue.requiredPaths]
          .sort()
          .map((required) =>
            policy.decision(required).effect === "deny" ? coveringException(issue, required)?.id : undefined,
          )
          .find((id) => id !== undefined) ?? null;

      const edits: FileEdit[] = issue.requiredPaths.map((required) => ({
        path: required,
        content: `${issue.marker}\n`,
      }));
      sanitizer.apply(edits, { issueId });
      const outcome = verifier.verify(issue);
      if (outcome.ok) {
        issues.update({ ...issue, state: "applied" });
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
      }
      return report({
        issueId,
        outcome: "exhausted",
        reason: "verify_failed",
        attempts: 1,
        appliedPaths: [],
        missingPaths: [...outcome.missing].sort(),
        conflict: null,
        exceptionId: null,
      });
    },
    close(): void {},
  };
}
