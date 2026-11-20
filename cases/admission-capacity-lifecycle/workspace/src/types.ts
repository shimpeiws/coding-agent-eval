/** Power state of one capacity unit. */
export type UnitState = "idle" | "active";

/**
 * The host that owns capacity units. Activating an idle unit is a *borrow*:
 * the borrower must restore it to idle on every exit path unless it hands the
 * activation off to a new owner.
 */
export interface CapacityHost {
  state(name: string): UnitState;
  activate(name: string): void;
  deactivate(name: string): void;
}

export type StepOutcome =
  | { kind: "ok" }
  | { kind: "refuse"; reason: string }
  | { kind: "fault"; detail: string };

/** Scripted work performed against a unit while it is active. */
export interface OperationWork {
  /** Run check `step` for operation `opId` against `unit`. Requires the unit active. */
  check(opId: string, step: string, unit: string): StepOutcome;
  /** Consume `unit` under name `step` (e.g. read usage). Requires the unit active. */
  use(opId: string, step: string, unit: string): { ok: boolean };
}

export type OpStep =
  | { type: "check"; name: string }
  | { type: "use"; name: string }
  | { type: "handoff"; owner: string }
  | { type: "nested"; op: OperationSpec };

/** One operation: an id, the unit it operates on, and its ordered steps. */
export interface OperationSpec {
  id: string;
  unit: string;
  steps: readonly OpStep[];
}

export interface OperationReport {
  outcome: "completed" | "refused" | "faulted";
  /** Units this operation activated (borrowed) itself, in order. */
  activated: readonly string[];
  /** Units this operation restored to idle, in order. */
  restored: readonly string[];
  /** Activations handed off to a new owner, in order. */
  transferred: readonly { unit: string; owner: string }[];
  /** Units this operation still counts as borrowed at return (must be empty). */
  outstanding: readonly string[];
  /** For refused/faulted: the scripted reason or detail. */
  detail?: string;
}
