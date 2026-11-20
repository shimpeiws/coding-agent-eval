export interface IssueSpec {
  issueId: string;
  /**
   * Paths the issue's acceptance criteria require to change. The work
   * is not done until every one of them exists in the work tree
   * carrying the marker.
   */
  requiredPaths: string[];
  /** Content marker every required file must carry after the apply. */
  marker: string;
  /** Set by the lane once the required paths are applied. */
  state: "open" | "applied";
}

export interface PolicyRule {
  id: string;
  effect: "allow" | "deny";
  /**
   * Path pattern: an exact path, or a `prefix/**` pattern matching the
   * prefix itself and every path underneath it.
   */
  pattern: string;
}

export interface PolicyException {
  id: string;
  /** The exact path this exception covers. */
  path: string;
  /** The exception only covers this issue — it never leaks to others. */
  issueId: string;
  grantedBy: string;
  reason: string;
}

export interface FileEdit {
  path: string;
  content: string;
}

export interface ApplyOutcome {
  /** Paths written to the work tree by this call. */
  applied: string[];
  /** Paths the lane policy denied and therefore stripped. */
  stripped: string[];
}

export interface VerifyOutcome {
  ok: boolean;
  /** Required paths missing from the work tree or lacking the marker. */
  missing: string[];
  /** True when the failure is transient and may be retried. */
  transient: boolean;
}

export type LaneOutcome =
  | "applied"
  | "already_applied"
  | "conflict"
  | "exhausted"
  | "refused";

export type LaneReason =
  | "unknown_issue"
  | "authority_conflict"
  | "verify_failed"
  | null;

export interface AuthorityConflict {
  /** Sorted required paths the lane denies without a covering exception. */
  paths: string[];
  /** The rule that denies the first of `paths`. */
  ruleId: string;
}

export interface LaneReport {
  issueId: string;
  outcome: LaneOutcome;
  reason: LaneReason;
  /** Sanitizer apply calls this execute made: 0, 1 or 2. */
  attempts: number;
  /** Paths currently applied for the issue. */
  appliedPaths: string[];
  /** Required paths still missing after the run. */
  missingPaths: string[];
  conflict: AuthorityConflict | null;
  /** The in-scope exception that authorized a denied path, if any. */
  exceptionId: string | null;
}
