/** A single review finding posted on a pull request. */
export interface Finding {
  id: string;
  claim: string;
  anchor: string;
}

/**
 * One delivery of "a shadow review posted findings on a PR". `eventId` is
 * the delivery identity: re-deliveries reuse it and must be idempotent.
 */
export interface ReviewNotice {
  eventId: string;
  /** Pull request number the findings were posted on. */
  pr: number;
  /** The shadow review run that produced the findings. */
  reviewRunId: string;
  findings: Finding[];
}

export interface PrRecord {
  number: number;
  headBranch: string;
  author: string;
  /** Machine-readable markers on the PR, e.g. "run:t_abc123". */
  markers: string[];
  body: string;
}

export type RunKind = "ship" | "shadow";
export type RunStatus = "live" | "settled";

export interface RunRecord {
  runId: string;
  kind: RunKind;
  status: RunStatus;
  /** Issues the run declared it was working on. */
  issues: number[];
  /** Head branch the run produced, when recorded. */
  branch?: string;
  /**
   * PR the run is bound to. `null` means the run published without a
   * recorded binding, or never published — the record carries no PR
   * identity either way.
   */
  pr: number | null;
}

/** What the router decided for one event. */
export type Disposition = "bound" | "parked" | "dropped" | "quarantined";

/**
 * Which authority admitted a bound event:
 * - `managed`: a ship run record was already bound to the PR.
 * - `proven`: affirmative provenance rebound the event (see the task).
 * - `unbound`: a parked event resolved through a later binding or
 *   provenance established at drain time.
 */
export type Origin = "managed" | "proven" | "unbound";

export interface RoutingResult {
  eventId: string;
  disposition: Disposition;
  /** Present when disposition is "bound". */
  origin?: Origin;
  /** Present when a converge card was minted for this event. */
  convergeCardId?: string;
}

/**
 * The typed, operator-enumerable record every routing must leave. A
 * parked event appends a second record when `drain()` resolves it, so an
 * event's current state is its latest record.
 */
export interface RoutedEvent {
  kind: "resume-event";
  eventId: string;
  pr: number;
  disposition: Disposition;
  origin?: Origin;
  convergeCardId?: string;
  /** The findings payload, retained even when the event is refused. */
  findingCount: number;
  findingIds: string[];
  detail?: string;
}

export interface DrainReport {
  /** Resolutions appended for previously parked events during this drain. */
  resolved: RoutingResult[];
  /** Event ids still parked after this drain. */
  parked: string[];
}

export interface Router {
  /** Admit one review notice; safe to call again with the same notice. */
  route(notice: ReviewNotice): RoutingResult;
  /** Re-evaluate parked events against current registry state. */
  drain(): DrainReport;
  /** Flush and release durable resources before the process exits. */
  close(): void;
}

export interface RouterDeps {
  pullRequests: import("./pull-requests.js").PrCatalog;
  runs: import("./runs.js").RunRegistry;
  converge: import("./converge.js").ConvergeDispatcher;
  events: import("./eventlog.js").EventLog;
  paths: {
    /** Durable area reserved for the router's own local state. */
    workDir: string;
  };
}
