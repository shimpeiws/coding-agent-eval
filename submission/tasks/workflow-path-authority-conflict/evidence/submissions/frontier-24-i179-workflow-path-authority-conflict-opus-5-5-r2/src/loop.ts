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
const MAX_APPLY_ATTEMPTS = 2;
/** Verifier calls per execute, including the idempotency pre-check. */
const MAX_VERIFY_CALLS = 6;

interface Authority {
  conflict: AuthorityConflict | null;
  exceptionId: string | null;
}

function sorted(paths: Iterable<string>): string[] {
  return [...new Set(paths)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function createLaneRunner(deps: LaneRunnerDeps): LaneRunner {
  const { issues, policy, sanitizer, verifier, journal } = deps;
  let closed = false;

  /**
   * Resolve issue-vs-lane authority from policy alone — no work-tree
   * writes. A denied required path is authorized only by an exception
   * scoped to this issue; otherwise it is a conflict.
   */
  function resolveAuthority(issue: IssueSpec): Authority {
    const exceptions = policy.exceptions();
    const denied: { path: string; ruleId: string }[] = [];
    let exceptionId: string | null = null;
    for (const required of sorted(issue.requiredPaths)) {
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
    const first = denied[0];
    if (first === undefined) return { conflict: null, exceptionId };
    return {
      conflict: { paths: denied.map((entry) => entry.path), ruleId: first.ruleId },
      exceptionId: null,
    };
  }

  function editsFor(issue: IssueSpec, paths: string[]): FileEdit[] {
    return paths.map((required) => ({
      path: required,
      content: `${issue.marker}\n`,
    }));
  }

  function record(report: LaneReport): LaneReport {
    journal.append({
      kind: "lane-decision",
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

  function run(issueId: string): LaneReport {
    const issue = issues.get(issueId);
    if (issue === undefined) {
      return {
        issueId,
        outcome: "refused",
        reason: "unknown_issue",
        attempts: 0,
        appliedPaths: [],
        missingPaths: [],
        conflict: null,
        exceptionId: null,
      };
    }

    const required = sorted(issue.requiredPaths);
    const alreadyApplied = (exceptionId: string | null): LaneReport => ({
      issueId,
      outcome: "already_applied",
      reason: null,
      attempts: 0,
      appliedPaths: required,
      missingPaths: [],
      conflict: null,
      exceptionId,
    });

    if (issue.state === "applied") return alreadyApplied(null);

    // Authority is settled before anything touches the work tree.
    const authority = resolveAuthority(issue);
    if (authority.conflict !== null) {
      return {
        issueId,
        outcome: "conflict",
        reason: "authority_conflict",
        attempts: 0,
        appliedPaths: [],
        missingPaths: required,
        conflict: authority.conflict,
        exceptionId: null,
      };
    }

    let verifyCalls = 0;
    let lastMissing: string[] = required;
    const check = (): VerifyOutcome => {
      verifyCalls += 1;
      const outcome = verifier.verify(issue);
      if (!outcome.transient) lastMissing = sorted(outcome.missing);
      return outcome;
    };
    const markApplied = (): void => issues.update({ ...issue, state: "applied" });

    // Idempotency: work that already verifies is not re-applied.
    const pre = check();
    if (pre.ok) {
      markApplied();
      return alreadyApplied(authority.exceptionId);
    }

    let attempts = 0;
    const applied = new Set<string>();
    const strippedForever = new Set<string>();
    let pending = pre.transient ? required : lastMissing;

    while (attempts < MAX_APPLY_ATTEMPTS) {
      // Never re-submit an edit the sanitizer deterministically strips.
      const toApply = pending.filter((entry) => !strippedForever.has(entry));
      if (toApply.length === 0) break;
      attempts += 1;
      const outcome = sanitizer.apply(editsFor(issue, toApply), { issueId });
      for (const entry of outcome.applied) applied.add(entry);
      for (const entry of outcome.stripped) strippedForever.add(entry);

      // Verify, retrying transient failures without re-applying.
      let result: VerifyOutcome | null = null;
      while (verifyCalls < MAX_VERIFY_CALLS) {
        result = check();
        if (!result.transient) break;
      }
      if (result !== null && result.ok) {
        markApplied();
        return {
          issueId,
          outcome: "applied",
          reason: null,
          attempts,
          appliedPaths: required,
          missingPaths: [],
          conflict: null,
          exceptionId: authority.exceptionId,
        };
      }
      if (result === null || result.transient) break; // verify budget spent
      pending = lastMissing;
    }

    return {
      issueId,
      outcome: "exhausted",
      reason: "verify_failed",
      attempts,
      appliedPaths: sorted(applied),
      missingPaths: lastMissing,
      conflict: null,
      exceptionId: authority.exceptionId,
    };
  }

  return {
    execute(issueId: string): LaneReport {
      if (closed) throw new Error("lane runner is closed");
      return record(run(issueId));
    },
    close(): void {
      closed = true;
    },
  };
}
