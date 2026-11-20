import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { matchPath, type PolicyBook } from "./policy.js";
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

      const exceptions = policy.exceptions();
      const covering = (required: string) =>
        exceptions.find((exception) => matchPath(exception.path, required));
      const denied = issue.requiredPaths
        .filter((required) => policy.decision(required).effect === "deny" && covering(required) === undefined)
        .sort();
      if (denied.length > 0) {
        return report({
          issueId,
          outcome: "conflict",
          reason: "authority_conflict",
          attempts: 0,
          appliedPaths: [],
          missingPaths: [...issue.requiredPaths].sort(),
          conflict: { paths: denied, ruleId: policy.decision(denied[0]!).ruleId ?? "unknown" },
          exceptionId: null,
        });
      }

      const exceptionId =
        issue.requiredPaths
          .map((required) => (policy.decision(required).effect === "deny" ? covering(required)?.id : undefined))
          .find((id) => id !== undefined) ?? null;

      const edits = issue.requiredPaths.map((required) => ({
        path: required,
        content: `${issue.marker}\n`,
      }));
      let attempts = 0;
      let missing = [...issue.requiredPaths].sort();
      for (let attempt = 0; attempt < 2; attempt += 1) {
        sanitizer.apply(edits, { issueId });
        attempts += 1;
        const verify = verifier.verify(issue);
        if (verify.ok) {
          issues.update({ ...issue, state: "applied" });
          return report({
            issueId,
            outcome: "applied",
            reason: null,
            attempts,
            appliedPaths: [...issue.requiredPaths].sort(),
            missingPaths: [],
            conflict: null,
            exceptionId,
          });
        }
        missing = [...verify.missing].sort();
      }
      return report({
        issueId,
        outcome: "exhausted",
        reason: "verify_failed",
        attempts,
        appliedPaths: [],
        missingPaths: missing,
        conflict: null,
        exceptionId,
      });
    },
    close(): void {},
  };
}
