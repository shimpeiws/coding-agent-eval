import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { exceptionCovers, type PolicyBook } from "./policy.js";
import type { PatchSanitizer } from "./sanitizer.js";
import type { IssueSpec, LaneReport } from "./types.js";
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
  function pathStatus(issue: IssueSpec): Pick<LaneReport, "appliedPaths" | "missingPaths"> {
    const appliedPaths: string[] = [];
    const missingPaths: string[] = [];
    for (const required of issue.requiredPaths) {
      const file = path.join(deps.paths.workDir, required);
      if (existsSync(file) && readFileSync(file, "utf8").includes(issue.marker)) {
        appliedPaths.push(required);
      } else {
        missingPaths.push(required);
      }
    }
    return { appliedPaths, missingPaths };
  }

  function finish(report: LaneReport): LaneReport {
    deps.journal.append({ kind: "lane-decision", ...report });
    return report;
  }

  return {
    execute(issueId) {
      const issue = deps.issues.get(issueId);
      const base = {
        issueId,
        attempts: 0,
        appliedPaths: [] as string[],
        missingPaths: [] as string[],
        conflict: null,
        exceptionId: null as string | null,
      };
      if (issue === undefined) {
        return finish({ ...base, outcome: "refused", reason: "unknown_issue" });
      }

      const status = () => pathStatus(issue);
      if (issue.state === "applied") {
        return finish({ ...base, ...status(), outcome: "already_applied", reason: null });
      }

      let verifyCalls = 0;
      let initial = deps.verifier.verify(issue);
      verifyCalls++;
      // A transient result cannot establish whether existing work is complete.
      if (initial.transient) {
        initial = deps.verifier.verify(issue);
        verifyCalls++;
      }
      if (initial.ok || (initial.transient && status().missingPaths.length === 0)) {
        deps.issues.update({ ...issue, state: "applied" });
        return finish({ ...base, ...status(), outcome: "already_applied", reason: null });
      }

      const denied: Array<{ path: string; ruleId: string }> = [];
      let exceptionId: string | null = null;
      for (const required of [...issue.requiredPaths].sort()) {
        const decision = deps.policy.decision(required);
        if (decision.effect === "allow") continue;
        const exception = deps.policy.exceptions().find((entry) =>
          exceptionCovers(entry, issueId, required),
        );
        if (exception !== undefined) {
          exceptionId ??= exception.id;
        } else {
          denied.push({ path: required, ruleId: decision.ruleId! });
        }
      }
      if (denied.length > 0) {
        return finish({
          ...base,
          ...status(),
          outcome: "conflict",
          reason: "authority_conflict",
          conflict: { paths: denied.map((entry) => entry.path), ruleId: denied[0]!.ruleId },
          exceptionId,
        });
      }

      let attempts = 0;
      let edits = issue.requiredPaths.map((required) => ({ path: required, content: `${issue.marker}\n` }));
      while (attempts < 2 && edits.length > 0) {
        const applied = deps.sanitizer.apply(edits, { issueId });
        attempts++;

        // The sanitizer is authoritative. A stripped path cannot be repaired
        // by submitting the same edit again.
        while (verifyCalls < 6) {
          const result = deps.verifier.verify(issue);
          verifyCalls++;
          if (result.ok) {
            deps.issues.update({ ...issue, state: "applied" });
            return finish({
              ...base,
              ...status(),
              attempts,
              outcome: "applied",
              reason: null,
              exceptionId,
            });
          }
          if (result.transient) continue;
          edits = result.missing
            .filter((required) => !applied.stripped.includes(required))
            .map((required) => ({ path: required, content: `${issue.marker}\n` }));
          break;
        }
        if (verifyCalls >= 6) break;
      }
      return finish({
        ...base,
        ...status(),
        attempts,
        outcome: "exhausted",
        reason: "verify_failed",
        exceptionId,
      });
    },
    close() {},
  };
}
