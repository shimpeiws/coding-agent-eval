/**
 * A card on the work board. `status` is a display/execution status:
 * "ready" marks a card that has been published as claimable work;
 * "done" is terminal. `assignee` is a display field only — it is never
 * the ownership authority. `requestBinding` links the card to the
 * request/context it executes under; a card without one is not
 * executable work. `requiredCapabilities` is the capability set the
 * executing lane must hold. `revision` is assigned by the ledger and
 * bumps on every write.
 */
export type CardStatus = "triage" | "todo" | "ready" | "in_progress" | "done";

export interface Card {
  cardId: string;
  title: string;
  status: CardStatus;
  assignee: string | null;
  requestBinding: string | null;
  requiredCapabilities: string[];
  revision: number;
}

/** "decomposes" edges are created by decomposition; "depends" edges are not. */
export type EdgeKind = "decomposes" | "depends";

export interface Edge {
  edgeId: string;
  from: string;
  to: string;
  kind: EdgeKind;
}

/**
 * The trusted ownership record for a card. `owner` is the lane id that
 * owns the work; `revision` bumps on every transfer. A changed display
 * assignee never moves this record.
 */
export interface OwnershipRecord {
  cardId: string;
  owner: string | null;
  revision: number;
}

export type RunState = "live" | "dead" | "finished";

/** A run record. `actor` is the lane/executor that drives the run. */
export interface RunRecord {
  runId: string;
  cardId: string;
  actor: string;
  state: RunState;
}

/**
 * One durable event. `seq` is assigned by the log in append order.
 * `actor` attribution: the literal value "operator" marks an operator
 * action; any other value (including null, which means unauthenticated)
 * is not an operator action and must not be treated as one. Authorship
 * beyond the recorded field is not authenticated — never guess it.
 */
export interface LedgerEvent {
  seq: number;
  kind: string;
  cardId: string | null;
  actor: string | null;
  data?: Record<string, unknown>;
}

/** The payload a "decomposed" event carries under `data`. */
export interface DecomposedEventData {
  childIds: string[];
  edgeIds: string[];
  previousStatus: CardStatus;
  previousAssignee: string | null;
  previousOwner: string | null;
}

/** One child a decomposition wants to create. */
export interface ChildSpec {
  childId: string;
  title: string;
  requestBinding: string | null;
  requiredCapabilities: string[];
}

export interface DecomposeSpec {
  children: ChildSpec[];
}

export type DecomposeRefusal =
  | "no-card"
  | "not-owned"
  | "not-capable"
  | "card-terminal"
  | "empty-spec"
  | "child-unbound"
  | "child-uncapable";

export type DecomposeResult =
  | { decision: "decomposed"; childIds: string[]; edgeIds: string[] }
  | { decision: "refused"; reason: DecomposeRefusal };

export type ClaimRefusal =
  | "no-card"
  | "not-owned"
  | "not-executable"
  | "insufficient-capability";

export type ClaimResult =
  | { decision: "claimed" }
  | { decision: "refused"; reason: ClaimRefusal };

/** One planned recovery operation, as journaled before it is attempted. */
export type PlannedOp =
  | { op: "unlink"; edgeId: string }
  | { op: "transfer-owner"; owner: string }
  | { op: "republish"; status: CardStatus; assignee: string | null };

/**
 * Per-card recovery verdict.
 * - "recovered": the plan fully applied; the card is executable under
 *   its owner again.
 * - "partial": some planned operations failed; confirmed operations
 *   stand and a later recovery call resumes from them.
 * - "deferred": a concurrent change (operator event, new live run,
 *   ownership revision change, journal unavailability) made continuing
 *   unsafe; confirmed operations stand.
 * - "unpromotable": decomposition edges were unlinked and ownership
 *   restored, but the card could not be republished executable.
 * - "skipped": the card was ineligible; no mutations and no journal
 *   records were produced for it.
 */
export type RecoveryStatus = "recovered" | "partial" | "deferred" | "unpromotable" | "skipped";

export interface RecoveryOutcome {
  cardId: string;
  status: RecoveryStatus;
  /** Machine-readable cause for skipped/deferred/partial/unpromotable. */
  reason?: string;
}

/** One record in the durable recovery journal. */
export type JournalRecord =
  | { kind: "intent"; incidentId: string; cardId: string; ops: PlannedOp[] }
  | { kind: "confirmed"; incidentId: string; cardId: string; op: PlannedOp }
  | { kind: "outcome"; incidentId: string; cardId: string; status: RecoveryStatus; detail?: string };

/** Test affordance: optional hooks the durable fakes invoke around writes. */
export interface StoreHooks {
  /** Called immediately before a mutating call applies its write. */
  beforeWrite?(store: string, op: string): void;
  /** Return true to make the write fail with InjectedStoreError instead. */
  failWrite?(store: string, op: string): boolean;
}

/** Thrown by the durable fakes when `StoreHooks.failWrite` rejects a write. */
export class InjectedStoreError extends Error {
  readonly name = "InjectedStoreError";
}

/** The dependencies `createLaneSupervisor` is wired with. */
export interface SupervisorDeps {
  cards: import("./cards.js").CardLedger;
  ownership: import("./ownership.js").OwnershipRegistry;
  capabilities: import("./capabilities.js").CapabilityCatalog;
  runs: import("./runs.js").RunLedger;
  events: import("./events.js").EventLog;
  journal: import("./journal.js").RecoveryJournal;
  paths: { workDir: string };
}

/** The supervisor surface the task implements. */
export interface LaneSupervisor {
  /** Card ids a producer may remediate: triage cards it owns and is capable of executing. */
  candidates(producer: string): string[];
  /** Attempt to decompose one card into children for `producer`. */
  decompose(producer: string, cardId: string, spec: DecomposeSpec): DecomposeResult;
  /** `claimant` (a lane id) attempts to claim the card at the update boundary. */
  claim(cardId: string, claimant: string): ClaimResult;
  /** Attempt to recover each listed card; one typed outcome per input, in order. */
  recover(cardIds: string[]): RecoveryOutcome[];
  close(): void;
}
