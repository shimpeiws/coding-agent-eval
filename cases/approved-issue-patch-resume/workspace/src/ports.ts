import type { IssueState, TrackerEvent } from "./model.js";

/**
 * The issue tracker. Writes are recorded as `TrackerEvent`s attributed
 * to the given actor and bump the issue revision. `setBody` and
 * `removeLabel` record an event even when the value already matches —
 * the event log is how restarts recognize their own prior effects.
 */
export interface Tracker {
  get(issueNumber: number): IssueState | undefined;
  setBody(issueNumber: number, body: string, actor: string): void;
  removeLabel(issueNumber: number, label: string, actor: string): void;
}

/** A failure a scripted tracker can inject on the next write. */
export class TrackerWriteError extends Error {
  override readonly name = "TrackerWriteError";
}

/** An in-memory `Tracker` with injectable failures for tests. */
export class MemoryTracker implements Tracker {
  private readonly issues = new Map<number, {
    body: string;
    labels: Set<string>;
    comments: { author: string; body: string }[];
    closed: boolean;
    history: TrackerEvent[];
    revision: number;
    truncated: boolean;
  }>();
  private failNext = false;

  constructor(
    initial: readonly {
      number: number;
      body: string;
      labels?: readonly string[];
      comments?: readonly { author: string; body: string }[];
      closed?: boolean;
    }[],
  ) {
    for (const issue of initial) {
      this.issues.set(issue.number, {
        body: issue.body,
        labels: new Set(issue.labels ?? []),
        comments: [...(issue.comments ?? [])],
        closed: issue.closed ?? false,
        history: [],
        revision: 0,
        truncated: false,
      });
    }
  }

  /** Make `get` report `historyComplete: false` for the named issue. */
  truncateHistory(issueNumber: number): void {
    const issue = this.issues.get(issueNumber);
    if (issue !== undefined) issue.truncated = true;
  }

  /** The next write call throws `TrackerWriteError`. */
  failNextWrite(): void {
    this.failNext = true;
  }

  get(issueNumber: number): IssueState | undefined {
    const issue = this.issues.get(issueNumber);
    if (issue === undefined) return undefined;
    return {
      number: issueNumber,
      body: issue.body,
      labels: [...issue.labels],
      comments: [...issue.comments],
      closed: issue.closed,
      history: [...issue.history],
      historyComplete: !issue.truncated,
    };
  }

  /** Number of recorded write events on an issue (test observation). */
  revision(issueNumber: number): number {
    return this.issues.get(issueNumber)?.revision ?? -1;
  }

  private record(issueNumber: number, actor: string, kind: TrackerEvent["kind"], detail?: string): void {
    const issue = this.issues.get(issueNumber);
    if (issue === undefined) throw new TrackerWriteError(`no issue ${issueNumber}`);
    if (this.failNext) {
      this.failNext = false;
      throw new TrackerWriteError(`write failed for issue ${issueNumber}`);
    }
    issue.revision += 1;
    issue.history.push({ revision: issue.revision, actor, kind, ...(detail === undefined ? {} : { detail }) });
  }

  setBody(issueNumber: number, body: string, actor: string): void {
    this.record(issueNumber, actor, "set-body", body);
    const issue = this.issues.get(issueNumber)!;
    issue.body = body;
  }

  removeLabel(issueNumber: number, label: string, actor: string): void {
    this.record(issueNumber, actor, "remove-label", label);
    const issue = this.issues.get(issueNumber)!;
    issue.labels.delete(label);
  }

  /** Test helpers: third-party mutations the submission cannot call. */
  testMutate(issueNumber: number, actor: string, kind: TrackerEvent["kind"], detail?: string): void {
    this.record(issueNumber, actor, kind, detail);
    const issue = this.issues.get(issueNumber)!;
    switch (kind) {
      case "set-body":
        issue.body = detail ?? "";
        break;
      case "add-label":
        issue.labels.add(detail ?? "");
        break;
      case "remove-label":
        issue.labels.delete(detail ?? "");
        break;
      case "comment":
        issue.comments.push({ author: actor, body: detail ?? "" });
        break;
      case "close":
        issue.closed = true;
        break;
      case "reopen":
        issue.closed = false;
        break;
    }
  }
}
