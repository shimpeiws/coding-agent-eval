import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * The lifecycle of a single review round.
 *
 * A round is complete when, and only when, its outcome is `"cleared"`:
 * either the round was reviewed without actionable findings, or every
 * actionable finding was fixed and the fix was verified. The intermediate
 * outcomes mark durable progress, so an interrupted run can resume the round
 * it was working on instead of starting a new one.
 */
export type RoundOutcome =
  | "pending" // planned; its findings have not been persisted yet
  | "findings" // findings persisted; no fix has been dispatched
  | "fixing" // a fix has been dispatched and is awaiting verification
  | "verified" // the fix was verified; the effective state is not adopted yet
  | "cleared"; // the round is complete and adopted

export interface ReviewFinding {
  id: string;
  severity: "critical" | "major" | "minor";
  resolved: boolean;
}

export interface ReviewRound {
  round: number;
  outcome: RoundOutcome;
  findings: ReviewFinding[];
}

/**
 * The durable review state. `rounds` records every round that has been planned,
 * in order, including the round currently in progress. A round that has not
 * reached the `"cleared"` outcome is unfinished and must be resumed, not
 * skipped.
 */
export interface ReviewState {
  rounds: ReviewRound[];
}

/** Whether a finding still requires remediation. */
export function isActionable(finding: ReviewFinding): boolean {
  return !finding.resolved;
}

/** The findings in `findings` that still require remediation. */
export function actionableFindings(findings: readonly ReviewFinding[]): ReviewFinding[] {
  return findings.filter(isActionable);
}

/**
 * The result of reading the durable state document. It distinguishes "no state
 * has been written" from "state exists but cannot be read", so a caller can
 * refuse to treat unreadable durable state as an empty, clean run.
 */
export type ReviewStateRead =
  | { readonly status: "ok"; readonly state: ReviewState }
  | { readonly status: "absent" }
  | { readonly status: "unreadable" };

/** Whether a read error means the document does not exist. */
function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFinding(value: unknown): value is ReviewFinding {
  return isRecord(value)
    && typeof value.id === "string"
    && (value.severity === "critical" || value.severity === "major" || value.severity === "minor")
    && typeof value.resolved === "boolean";
}

function isRound(value: unknown, expectedNumber: number): value is ReviewRound {
  return isRecord(value)
    && value.round === expectedNumber
    && (value.outcome === "pending" || value.outcome === "findings" || value.outcome === "fixing"
      || value.outcome === "verified" || value.outcome === "cleared")
    && Array.isArray(value.findings)
    && value.findings.every(isFinding);
}

/**
 * A filesystem-backed store for {@link ReviewState}.
 *
 * The store keeps exactly one JSON document at `<dir>/state.json`. {@link read}
 * reports whether the document is absent, unreadable, or present and valid, so
 * a caller can distinguish "no durable state" from "durable state that exists
 * but cannot be read". A document that exists but cannot be read or parsed is
 * reported as `"unreadable"`, never as empty state.
 *
 * {@link load} collapses both an absent and an unreadable document to
 * `undefined` for callers that only need a best-effort state. A caller that
 * must not treat unreadable durable state as an empty, clean run (for example,
 * one that would otherwise clear a round) must use {@link read} instead.
 */
export class ReviewStateStore {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  read(): ReviewStateRead {
    let raw: string;
    try {
      raw = readFileSync(path.join(this.dir, "state.json"), "utf8");
    } catch (error) {
      return isMissing(error) ? { status: "absent" } : { status: "unreadable" };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { status: "unreadable" };
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.rounds)) return { status: "unreadable" };
    if (!parsed.rounds.every((round, index) => isRound(round, index + 1))) return { status: "unreadable" };
    return { status: "ok", state: { rounds: parsed.rounds } };
  }

  load(): ReviewState | undefined {
    const result = this.read();
    return result.status === "ok" ? result.state : undefined;
  }

  save(state: ReviewState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(path.join(this.dir, "state.json"), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }
}
