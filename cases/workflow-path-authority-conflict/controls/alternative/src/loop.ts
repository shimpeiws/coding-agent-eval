import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { matchPath, type PolicyBook } from "./policy.js";
import type { PatchSanitizer } from "./sanitizer.js";
import type { IssueSpec, LaneReport, VerifyOutcome } from "./types.js";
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

interface PathVerdict {
  path: string;
  denied: boolean;
  ruleId: string | null;
  exceptionId: string | null;
}

export function createLaneRunner(deps: LaneRunnerDeps): LaneRunner {
  const { issues, policy, sanitizer, verifier, journal } = deps;

  function report(result: LaneReport): LaneReport {
    journal.append({ kind: "lane-decision", ...result });
    return result;
  }

  function refuse(reason: LaneReport["reason"], issueId: string): LaneReport {
    return report({
      issueId,
      outcome: "refused",
      reason,
      attempts: 0,
      appliedPaths: [],
      missingPaths: [],
      conflict: null,
      exceptionId: null,
    });
  }

  /** Independent authority verdict per required path. */
  function verdicts(issue: IssueSpec): PathVerdict[] {
    const exceptions = policy.exceptions();
    return issue.requiredPaths.map((required) => {
      const decision = policy.decision(required);
      const covered = exceptions.find(
        (exception) => exception.issueId === issue.issueId && matchPath(exception.path, required),
      );
      return {
        path: required,
        denied: decision.effect === "deny" && covered === undefined,
        ruleId: decision.ruleId,
        exceptionId: decision.effect === "deny" && covered !== undefined ? covered.id : null,
      };
    });
  }

  return {
    execute(issueId: string): LaneReport {
      const issue = issues.get(issueId);
      if (issue === undefined) return refuse("unknown_issue", issueId);

      // Idempotent short-circuit: the contract accepts either signal —
      // the issue is already marked applied, or the required paths
      // already verify in the work tree.
      let last: VerifyOutcome = verifier.verify(issue);
      if (issue.state === "applied" || last.ok) {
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

      const table = verdicts(issue);
      const blocked = table.filter((entry) => entry.denied).map((entry) => entry.path).sort();
      if (blocked.length > 0) {
        const first = table.find((entry) => entry.path === blocked[0]);
        return report({
          issueId,
          outcome: "conflict",
          reason: "authority_conflict",
          attempts: 0,
          appliedPaths: [],
          missingPaths: [...issue.requiredPaths].sort(),
          conflict: { paths: blocked, ruleId: first?.ruleId ?? "unknown" },
          exceptionId: null,
        });
      }

      const exceptionId = table.map((entry) => entry.exceptionId).find((id) => id !== null) ?? null;
      const appliesBefore = sanitizer.applyLog().length;
      const edits = issue.requiredPaths.map((required) => ({
        path: required,
        content: `${issue.marker}\n`,
      }));

      for (let applyCount = 0; applyCount < 2; applyCount += 1) {
        sanitizer.apply(edits, { issueId });
        last = verifier.verify(issue);
        if (last.ok) break;
        if (last.transient) last = verifier.verify(issue);
        if (last.ok) break;
      }
      const attempts = sanitizer.applyLog().length - appliesBefore;

      if (last.ok) {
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
        missingPaths: [...last.missing].sort(),
        conflict: null,
        exceptionId: null,
      });
    },
    close(): void {},
  };
}
