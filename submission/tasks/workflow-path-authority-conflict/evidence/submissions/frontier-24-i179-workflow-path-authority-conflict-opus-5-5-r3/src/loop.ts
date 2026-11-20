import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import { exceptionCovers, type PolicyBook } from "./policy.js";
import type { PatchSanitizer } from "./sanitizer.js";
import type {
  AuthorityConflict,
  FileEdit,
  IssueSpec,
  LaneReport,
  VerifyOutcome,
} from "./types.js";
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

/** Sanitizer apply calls per execute: the first apply plus one repair. */
const MAX_ATTEMPTS = 2;
/** Verifier calls per execute, transient retries included. */
const MAX_VERIFY_CALLS = 6;

interface Authority {
  conflict: AuthorityConflict | null;
  exceptionId: string | null;
}

export function createLaneRunner(deps: LaneRunnerDeps): LaneRunner {
  const { issues, policy, sanitizer, verifier, journal } = deps;
  let closed = false;

  /**
   * Resolve every required path against the lane policy before any
   * apply: a denied path is authorized only by an exception scoped to
   * this issue; anything else is a conflict, never a repair target.
   */
  function resolveAuthority(issue: IssueSpec): Authority {
    const exceptions = policy.exceptions();
    const denied: { path: string; ruleId: string }[] = [];
    let exceptionId: string | null = null;
    for (const required of [...new Set(issue.requiredPaths)].sort()) {
      const decision = policy.decision(required);
      if (decision.effect === "allow") continue;
      const covering = exceptions.find((exception) =>
        exceptionCovers(exception, issue.issueId, required),
      );
      if (covering !== undefined) {
        exceptionId ??= covering.id;
        continue;
      }
      denied.push({ path: required, ruleId: decision.ruleId ?? "" });
    }
    if (denied.length === 0) return { conflict: null, exceptionId };
    return {
      conflict: { paths: denied.map((entry) => entry.path), ruleId: denied[0]!.ruleId },
      exceptionId: null,
    };
  }

  /** Cheap work-tree probe: do the required files already carry the marker? */
  function looksApplied(issue: IssueSpec): boolean {
    return issue.requiredPaths.every((required) => {
      const target = path.join(deps.paths.workDir, required);
      return existsSync(target) && readFileSync(target, "utf8").includes(issue.marker);
    });
  }

  function editsFor(issue: IssueSpec, paths: string[]): FileEdit[] {
    return paths.map((required) => ({
      path: required,
      content: `${issue.marker}\n// ${issue.issueId}: ${required}\n`,
    }));
  }

  function record(report: LaneReport): LaneReport {
    journal.append({
      kind: "lane-decision",
      at: new Date().toISOString(),
      issueId: report.issueId,
      outcome: report.outcome,
      reason: report.reason,
      attempts: report.attempts,
      appliedPaths: [...report.appliedPaths],
      missingPaths: [...report.missingPaths],
      conflict:
        report.conflict === null
          ? null
          : { paths: [...report.conflict.paths], ruleId: report.conflict.ruleId },
      exceptionId: report.exceptionId,
    });
    return report;
  }

  function execute(issueId: string): LaneReport {
    if (closed) throw new Error("lane runner is closed");

    const base: LaneReport = {
      issueId,
      outcome: "refused",
      reason: null,
      attempts: 0,
      appliedPaths: [],
      missingPaths: [],
      conflict: null,
      exceptionId: null,
    };

    const issue = issues.get(issueId);
    if (issue === undefined) {
      return record({ ...base, outcome: "refused", reason: "unknown_issue" });
    }
    const required = [...new Set(issue.requiredPaths)];

    if (issue.state === "applied") {
      return record({ ...base, outcome: "already_applied", appliedPaths: required });
    }

    const authority = resolveAuthority(issue);
    if (authority.conflict !== null) {
      return record({
        ...base,
        outcome: "conflict",
        reason: "authority_conflict",
        missingPaths: [...authority.conflict.paths],
        conflict: authority.conflict,
      });
    }
    const exceptionId = authority.exceptionId;

    let verifyCalls = 0;
    /** Verify, retrying transient failures while the call budget lasts. */
    const verifyWithRetry = (budget: number): VerifyOutcome | null => {
      let last: VerifyOutcome | null = null;
      for (let used = 0; used < budget && verifyCalls < MAX_VERIFY_CALLS; used += 1) {
        verifyCalls += 1;
        last = verifier.verify(issue);
        if (!last.transient) return last;
      }
      return last;
    };
    const markApplied = (): void => {
      issues.update({ ...issue, state: "applied" });
    };

    // Idempotence: work already in the tree is confirmed, not re-applied.
    if (looksApplied(issue)) {
      const pre = verifyWithRetry(2);
      if (pre !== null && pre.ok) {
        markApplied();
        return record({ ...base, outcome: "already_applied", appliedPaths: required, exceptionId });
      }
    }

    const appliedSet = new Set<string>();
    const strippedSet = new Set<string>();
    let attempts = 0;
    let missing: string[] = required;
    let pending: string[] = required;

    while (attempts < MAX_ATTEMPTS && pending.length > 0) {
      attempts += 1;
      const outcome = sanitizer.apply(editsFor(issue, pending), { issueId });
      for (const applied of outcome.applied) appliedSet.add(applied);
      for (const stripped of outcome.stripped) strippedSet.add(stripped);

      const result = verifyWithRetry(MAX_VERIFY_CALLS - verifyCalls);
      if (result !== null && result.ok) {
        markApplied();
        return record({
          ...base,
          outcome: "applied",
          attempts,
          appliedPaths: required,
          exceptionId,
        });
      }
      if (result === null || result.transient) {
        // Verify budget spent on transient failures: nothing more to learn.
        missing = required.filter((entry) => !appliedSet.has(entry));
        break;
      }
      missing = result.missing;
      // Repair only what the sanitizer would actually write again.
      pending = missing.filter((entry) => !strippedSet.has(entry));
      if (verifyCalls >= MAX_VERIFY_CALLS) break;
    }

    return record({
      ...base,
      outcome: "exhausted",
      reason: "verify_failed",
      attempts,
      appliedPaths: required.filter((entry) => appliedSet.has(entry) && !missing.includes(entry)),
      missingPaths: [...missing].sort(),
      exceptionId,
    });
  }

  return {
    execute,
    close(): void {
      closed = true;
    },
  };
}
