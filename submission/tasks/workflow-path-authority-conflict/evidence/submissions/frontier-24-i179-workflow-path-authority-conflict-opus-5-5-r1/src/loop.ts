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
/** Verifier calls per execute, across pre-check, apply and repair. */
const MAX_VERIFY_CALLS = 6;
/** Verifier calls the idempotency pre-check may spend. */
const PRECHECK_VERIFY_CALLS = 2;

interface AuthorityResolution {
  conflict: AuthorityConflict | null;
  /** The in-scope exception that authorized a denied required path. */
  exceptionId: string | null;
}

function sorted(paths: Iterable<string>): string[] {
  return [...new Set(paths)].sort();
}

/**
 * Resolve issue-vs-lane authority for every required path, before any
 * apply. A denied path is authorized only by an exception scoped to
 * this issue; anything else is a conflict to report, not to retry.
 */
function resolveAuthority(policy: PolicyBook, issue: IssueSpec): AuthorityResolution {
  const exceptions = policy.exceptions();
  const denied: string[] = [];
  let exceptionId: string | null = null;
  for (const required of sorted(issue.requiredPaths)) {
    if (policy.decision(required).effect === "allow") continue;
    const grant = exceptions.find((exception) =>
      exceptionCovers(exception, issue.issueId, required),
    );
    if (grant !== undefined) {
      exceptionId ??= grant.id;
      continue;
    }
    denied.push(required);
  }
  if (denied.length === 0) return { conflict: null, exceptionId };
  const ruleId = policy.decision(denied[0]!).ruleId ?? "";
  return { conflict: { paths: denied, ruleId }, exceptionId };
}

export function createLaneRunner(deps: LaneRunnerDeps): LaneRunner {
  const { issues, policy, sanitizer, verifier, journal } = deps;
  let closed = false;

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
    const base = {
      issueId,
      attempts: 0,
      appliedPaths: [] as string[],
      missingPaths: [] as string[],
      conflict: null as AuthorityConflict | null,
      exceptionId: null as string | null,
    };

    const issue = issues.get(issueId);
    if (issue === undefined) {
      return { ...base, outcome: "refused", reason: "unknown_issue" };
    }
    const required = sorted(issue.requiredPaths);

    if (issue.state === "applied") {
      return { ...base, outcome: "already_applied", reason: null, appliedPaths: required };
    }

    // Authority first: a forbidden required path never reaches the
    // sanitizer, so the run cannot partially apply.
    const authority = resolveAuthority(policy, issue);
    if (authority.conflict !== null) {
      return {
        ...base,
        outcome: "conflict",
        reason: "authority_conflict",
        missingPaths: required,
        conflict: authority.conflict,
        exceptionId: authority.exceptionId,
      };
    }
    const exceptionId = authority.exceptionId;

    let verifyCalls = 0;
    // Verify until a non-transient answer or the call cap is reached.
    function settle(cap: number): VerifyOutcome | null {
      let last: VerifyOutcome | null = null;
      const limit = Math.min(cap, MAX_VERIFY_CALLS);
      while (verifyCalls < limit) {
        verifyCalls += 1;
        last = verifier.verify(issue!);
        if (!last.transient) return last;
      }
      return last;
    }

    function markApplied(): void {
      issues.update({ ...issue!, state: "applied" });
    }

    // Idempotency: work already in the tree is not re-applied.
    const precheck = settle(PRECHECK_VERIFY_CALLS);
    if (precheck?.ok === true) {
      markApplied();
      return { ...base, outcome: "already_applied", reason: null, appliedPaths: required, exceptionId };
    }

    const edits = new Map<string, FileEdit>(
      required.map((target) => [
        target,
        { path: target, content: `${issue.marker}\n// ${issue.issueId}: ${target}\n` },
      ]),
    );
    const applied = new Set<string>();
    const stripped = new Set<string>();
    let attempts = 0;
    let pending = required;
    let outcome: VerifyOutcome | null = null;
    let lastKnownMissing: string[] | null = null;

    while (attempts < MAX_ATTEMPTS && pending.length > 0) {
      attempts += 1;
      const result = sanitizer.apply(
        pending.map((target) => edits.get(target)!),
        { issueId },
      );
      for (const target of result.applied) applied.add(target);
      for (const target of result.stripped) stripped.add(target);

      // Leave room for the repair attempt's verification if one may follow.
      const reserve = attempts < MAX_ATTEMPTS ? PRECHECK_VERIFY_CALLS : 0;
      outcome = settle(MAX_VERIFY_CALLS - reserve);
      if (outcome === null || outcome.ok) break;
      if (outcome.transient) break; // a retry signal, not a repair instruction
      lastKnownMissing = sorted(outcome.missing);
      // Never re-apply what the sanitizer deterministically strips.
      pending = lastKnownMissing.filter((target) => edits.has(target) && !stripped.has(target));
    }

    // Transient failures are retried within the remaining verify budget.
    while (outcome !== null && !outcome.ok && outcome.transient && verifyCalls < MAX_VERIFY_CALLS) {
      outcome = settle(MAX_VERIFY_CALLS);
    }

    if (outcome?.ok === true) {
      markApplied();
      return {
        ...base,
        outcome: "applied",
        reason: null,
        attempts,
        appliedPaths: required,
        exceptionId,
      };
    }

    const missing =
      outcome !== null && !outcome.transient
        ? sorted(outcome.missing)
        : (lastKnownMissing ?? required.filter((target) => !applied.has(target)));
    return {
      ...base,
      outcome: "exhausted",
      reason: "verify_failed",
      attempts,
      appliedPaths: sorted(applied),
      missingPaths: missing,
      exceptionId,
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
