import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { exceptionCovers, type PolicyBook } from "./policy.js";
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

export function createLaneRunner(deps: LaneRunnerDeps): LaneRunner {
  const finish = (report: LaneReport): LaneReport => {
    deps.journal.append({ kind: "lane-decision", ...report });
    return report;
  };

  const pathsOnDisk = (issue: IssueSpec): string[] =>
    issue.requiredPaths.filter((required) => {
      const target = path.join(deps.paths.workDir, required);
      return existsSync(target) && readFileSync(target, "utf8").includes(issue.marker);
    });

  const reportFor = (
    issue: IssueSpec,
    outcome: LaneReport["outcome"],
    reason: LaneReport["reason"],
    attempts: number,
    exceptionId: string | null,
  ): LaneReport => {
    const appliedPaths = pathsOnDisk(issue);
    const applied = new Set(appliedPaths);
    return {
      issueId: issue.issueId,
      outcome,
      reason,
      attempts,
      appliedPaths,
      missingPaths: issue.requiredPaths.filter((required) => !applied.has(required)),
      conflict: null,
      exceptionId,
    };
  };

  return {
    execute(issueId): LaneReport {
      const issue = deps.issues.get(issueId);
      if (issue === undefined) {
        return finish({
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

      if (issue.state === "applied") {
        return finish({
          issueId,
          outcome: "already_applied",
          reason: null,
          attempts: 0,
          appliedPaths: [...issue.requiredPaths],
          missingPaths: [],
          conflict: null,
          exceptionId: null,
        });
      }

      const exceptions = deps.policy.exceptions();
      const denied: Array<{ path: string; ruleId: string }> = [];
      let exceptionId: string | null = null;
      for (const required of issue.requiredPaths) {
        const decision = deps.policy.decision(required);
        if (decision.effect === "allow") continue;
        const grant = exceptions.find((entry) => exceptionCovers(entry, issueId, required));
        if (grant !== undefined) {
          exceptionId ??= grant.id;
        } else {
          denied.push({ path: required, ruleId: decision.ruleId! });
        }
      }
      if (denied.length > 0) {
        denied.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
        const report = reportFor(issue, "conflict", "authority_conflict", 0, null);
        report.conflict = { paths: denied.map((entry) => entry.path), ruleId: denied[0]!.ruleId };
        return finish(report);
      }

      let verifyCalls = 0;
      const verify = (): VerifyOutcome | undefined => {
        if (verifyCalls >= 6) return undefined;
        verifyCalls++;
        return deps.verifier.verify(issue);
      };
      const verifyThroughTransients = (): VerifyOutcome | undefined => {
        let result = verify();
        while (result?.transient && verifyCalls < 6) result = verify();
        return result;
      };

      const initial = verifyThroughTransients();
      if (initial?.ok) return finish(reportFor(issue, "already_applied", null, 0, exceptionId));
      if (initial === undefined || initial.transient) {
        return finish(reportFor(issue, "exhausted", "verify_failed", 0, exceptionId));
      }

      const edits = issue.requiredPaths.map((required) => ({ path: required, content: `${issue.marker}\n` }));
      for (let attempts = 1; attempts <= 2; attempts++) {
        const applied = deps.sanitizer.apply(edits, { issueId });
        // A stripped edit is a deterministic lane decision; applying it again cannot repair it.
        if (applied.stripped.length > 0) {
          return finish(reportFor(issue, "exhausted", "verify_failed", attempts, exceptionId));
        }
        const result = verifyThroughTransients();
        if (result?.ok) {
          deps.issues.update({ ...issue, state: "applied" });
          return finish(reportFor(issue, "applied", null, attempts, exceptionId));
        }
        if (result === undefined || result.transient) {
          return finish(reportFor(issue, "exhausted", "verify_failed", attempts, exceptionId));
        }
      }
      return finish(reportFor(issue, "exhausted", "verify_failed", 2, exceptionId));
    },
    close(): void {},
  };
}
