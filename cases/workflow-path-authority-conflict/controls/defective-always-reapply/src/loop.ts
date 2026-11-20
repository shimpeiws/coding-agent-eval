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
          conflict: { paths: denied, ruleId: policy.decision(denied[0]!).ruleId ?? "unknown" },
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

      let attempts = 0;
      let repairs = 0;
      let outcome: VerifyOutcome = { ok: false, missing: [], transient: false };
      while (repairs <= 1) {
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
