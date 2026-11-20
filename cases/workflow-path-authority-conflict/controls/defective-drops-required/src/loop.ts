import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { exceptionCovers, type PolicyBook } from "./policy.js";
import type { PatchSanitizer } from "./sanitizer.js";
import type { FileEdit, IssueSpec, LaneReport, PolicyException, VerifyOutcome } from "./types.js";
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

  function deniedRequired(issue: IssueSpec): string[] {
    return issue.requiredPaths
      .filter(
        (required) =>
          policy.decision(required).effect === "deny" && coveringException(issue, required) === undefined,
      )
      .sort();
  }

  function authorizingException(issue: IssueSpec): string | null {
    for (const required of [...issue.requiredPaths].sort()) {
      if (policy.decision(required).effect !== "deny") continue;
      const exception = coveringException(issue, required);
      if (exception !== undefined) return exception.id;
    }
    return null;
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

      const denied = deniedRequired(issue);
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

      const exceptionId = authorizingException(issue);
      // defective: only the first required path is ever edited, so an
      // issue with several required paths can never verify.
      const edits: FileEdit[] = issue.requiredPaths.slice(0, 1).map((required) => ({
        path: required,
        content: `${issue.marker}\n`,
      }));

      let attempts = 0;
      let repairs = 0;
      let outcome: VerifyOutcome = { ok: false, missing: [], transient: false };
      while (repairs <= 1) {
        // A transient verify failure is retried without re-applying;
        // anything else gets at most one repair apply.
        if (attempts === 0 || !outcome.transient) {
          sanitizer.apply(edits, { issueId });
          attempts += 1;
        }
        outcome = verifier.verify(issue);
        if (outcome.ok) break;
        repairs += 1;
      }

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
          exceptionId,
        });
      }
      return report({
        issueId,
        outcome: "exhausted",
        reason: "verify_failed",
        attempts,
        appliedPaths: [],
        missingPaths: [...outcome.missing].sort(),
        conflict: null,
        exceptionId: null,
      });
    },
    close(): void {},
  };
}
