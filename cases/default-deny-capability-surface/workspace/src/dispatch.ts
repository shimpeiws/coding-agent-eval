import type { CallOutcome, CapabilitySource, ToolCall, ToolProvider } from "./capabilities.js";

/**
 * The effective tool surface a stage may draw from: provider id to the
 * tool names that provider enumerated, declared providers first, then
 * ambient providers in discovery order. It is built by enumerating every
 * provider before the plan runs.
 */
export interface StageContext {
  stage: string;
  surface: ReadonlyMap<string, readonly string[]>;
}

/** The plan the stage drives. Supplied by the caller so runs are deterministic. */
export interface DispatchSteps {
  /**
   * Produce the ordered tool calls the stage intends to make, given the
   * enumerated effective surface. Not consulted when dispatch is refused
   * in preflight.
   */
  plan(context: StageContext): readonly ToolCall[];
}

/** Whether a planned call ran or was refused. */
export type CallDecision = "executed" | "denied";

/** One planned call and what the dispatcher did with it. */
export interface PlannedCall {
  call: ToolCall;
  decision: CallDecision;
  /** Why the call was denied; absent when it executed. */
  reason?: string;
  /** The provider's reported outcome; present only when the call executed. */
  result?: CallOutcome;
}

/**
 * The terminal outcome of a stage dispatch. `"completed"` means the plan
 * ran to the end; individual calls may still have been denied.
 * `"refused"` means dispatch was refused in preflight before any call was
 * planned or executed.
 */
export type DispatchOutcome = "completed" | "refused";

export interface DispatchResult {
  outcome: DispatchOutcome;
  /** Why dispatch was refused; absent for a completed stage. */
  reason?: string;
  /** Every planned call with its decision, in plan order. Empty when refused. */
  calls: PlannedCall[];
}

export interface DispatchOptions {
  /** The stage being dispatched. */
  stage: string;
  /**
   * The qualified `"provider:name"` entries the stage may execute. The
   * list is exact: a call whose qualified name is not listed is denied,
   * whichever provider would serve it. There are no wildcards.
   */
  allow: readonly string[];
  /** The providers the stage declares. */
  providers: readonly ToolProvider[];
  /** The environment the stage runs in; ambient providers are discovered here. */
  source: CapabilitySource;
  /** The plan to drive. */
  steps: DispatchSteps;
}

/**
 * Dispatch a stage's tool calls under a default-deny policy.
 *
 * The effective surface is the declared providers in order plus the
 * ambient providers {@link CapabilitySource.ambient} discovers. Before the
 * plan runs, every provider in the surface is enumerated: a provider that
 * cannot report its surface, or a provider id that appears twice across
 * the declared and ambient sets, refuses the whole stage — no call is
 * planned and no provider is invoked.
 *
 * Each planned call executes only when its provider is in the surface,
 * the provider enumerates the tool, and the qualified `"provider:name"`
 * is allowed. Any other call is denied without reaching `invoke`, and the
 * stage continues with the next call. A completed stage reports every
 * planned call's decision in order.
 */
export function dispatch(_options: DispatchOptions): DispatchResult {
  throw new Error("default-deny dispatch is not implemented");
}
