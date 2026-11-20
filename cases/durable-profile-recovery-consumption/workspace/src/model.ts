/**
 * A durable approval to recover work under a specific profile identity.
 * The approval is bound to exactly one `(profileId, profileVersion)`
 * pair: work targeting a different profile identity may not use it.
 */
export interface RecoveryIntent {
  readonly intentId: string;
  readonly profileId: string;
  readonly profileVersion: number;
  readonly approvedBy: string;
  readonly state: IntentState;
}

/**
 * The lifecycle of a recovery intent. `pending` means the approval has
 * not been used. `consumed` means one worker has already launched with
 * it; a consumed intent is never reusable.
 */
export type IntentState = "pending" | "consumed";

/** What kind of dispatchable work an item is. */
export type WorkKind = "ordinary" | "recovery";

/**
 * One unit of work the dispatcher may launch. A `recovery` item must
 * carry `recoveryIntentId` naming the approved intent it recovers
 * under; an `ordinary` item must not carry one.
 */
export interface WorkItem {
  readonly workId: string;
  readonly profileId: string;
  readonly profileVersion: number;
  readonly kind: WorkKind;
  readonly recoveryIntentId?: string;
}

/** A launched worker record returned by the launcher port. */
export interface WorkerHandle {
  readonly workId: string;
  readonly slot: number;
  readonly recoveryIntentId?: string;
}

/**
 * The per-item outcome of a dispatch attempt.
 *
 * - `launched`: a worker started; for recovery work the intent is now
 *   consumed.
 * - `deferred`: capacity was unavailable; nothing about the item or its
 *   intent changed and the item remains eligible for a later dispatch.
 * - `refused`: the item violated the dispatch contract; nothing changed.
 * - `launch-failed`: the launcher threw; the intent, if any, remains
 *   pending.
 */
export type WorkStatus = "launched" | "deferred" | "refused" | "launch-failed";

/**
 * The documented refusal reasons. The dispatch contract checks them in
 * this order: `missing-intent` and `unexpected-intent` (shape of the
 * work item), then `unknown-intent`, `intent-consumed`, and
 * `profile-mismatch` (the referenced intent).
 */
export type RefusalReason =
  | "missing-intent"
  | "unexpected-intent"
  | "unknown-intent"
  | "intent-consumed"
  | "profile-mismatch";

/**
 * The recorded result for one work item, in input order. A recovery
 * item's outcome echoes the intent it was bound to: `recoveryIntentId`
 * is set on every outcome whose status is `launched`, `deferred`, or
 * `launch-failed`. A `refused` outcome may omit it.
 */
export interface WorkOutcome {
  readonly workId: string;
  readonly status: WorkStatus;
  readonly reason?: RefusalReason;
  readonly recoveryIntentId?: string;
}

/** The items a dispatch attempt processes. */
export interface DispatchInput {
  readonly work: readonly WorkItem[];
}

/**
 * The report of one dispatch attempt: one outcome per input work item,
 * in input order, plus the ledger snapshot after the attempt.
 */
export interface DispatchReport {
  readonly outcomes: readonly WorkOutcome[];
  readonly intents: readonly RecoveryIntent[];
}
