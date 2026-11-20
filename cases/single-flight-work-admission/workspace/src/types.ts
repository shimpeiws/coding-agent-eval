export type Producer = "scheduler" | "manual" | "replan";

/**
 * "claimed" and "running" are live statuses that occupy a subject's
 * single-flight slot. "parked", "resolved" and "terminal" are dead
 * weight: they never occupy the slot.
 */
export type ItemStatus = "claimed" | "running" | "parked" | "resolved" | "terminal";

export interface WorkItem {
  id: string;
  /** Stable work identity; dedup matches on this, never on labels. */
  subject: string;
  /** Isolation lane; occupancy is judged per (scope, subject). */
  scope: string;
  /** Optional reusable scheduling label; not an identity. */
  group?: string;
  producer: Producer;
  mintKey: string;
  status: ItemStatus;
}

export interface MintRequest {
  producer: Producer;
  /** Producer-scoped idempotency key; never a subject identity. */
  mintKey: string;
  subject: string;
  scope: string;
  group?: string;
  /** Explicit audited escape that mints despite a would-be occupant. */
  allowDuplicate?: boolean;
}

/** Foreign-driver evidence: someone outside this inventory drives the subject. */
export type Liveness =
  | { signal: "fresh"; driver: string }
  | { signal: "stale" }
  | { signal: "absent" };

export type Occupant =
  | { kind: "item"; itemId: string }
  | { kind: "foreign-driver"; driver: string };

export interface AuditEvent {
  type: "override-mint";
  producer: Producer;
  mintKey: string;
  subject: string;
  scope: string;
  /** What would have refused the mint, when a would-be occupant existed. */
  occupant?: Occupant;
}

export type MintResult =
  | { decision: "minted"; item: WorkItem; viaOverride?: true }
  | { decision: "refused"; occupant: Occupant };

export interface WorkInventory {
  items(): readonly WorkItem[];
  /** Records a new live item and returns it with its assigned id. */
  issue(record: {
    subject: string;
    scope: string;
    group?: string;
    producer: Producer;
    mintKey: string;
  }): WorkItem;
}

export interface MintPorts {
  inventory: WorkInventory;
  /** Liveness evidence for a subject driven outside this inventory. */
  liveness(subject: string): Liveness;
  /** Audit sink for explicit escapes. */
  audit(event: AuditEvent): void;
}
