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
 */
export function dispatch(options: DispatchOptions): DispatchResult {
  const refuse = (reason: string): DispatchResult => ({ outcome: "refused", reason, calls: [] });

  const ordered: ToolProvider[] = [...options.providers, ...options.source.ambient()];
  const surface = new Map<string, readonly string[]>();
  for (const provider of ordered) {
    if (surface.has(provider.id)) {
      return refuse(`provider id "${provider.id}" appears in both the declared and ambient surfaces`);
    }
    const tools = provider.enumerate();
    if (tools === undefined) {
      return refuse(`provider "${provider.id}" cannot enumerate its tool surface`);
    }
    surface.set(provider.id, [...tools]);
  }

  const allow = new Set(options.allow);
  const calls: PlannedCall[] = [];
  for (const call of options.steps.plan({ stage: options.stage, surface })) {
    const provider = ordered.find((entry) => entry.id === call.provider);
    const tools = surface.get(call.provider);
    const qualified = `${call.provider}:${call.name}`;
    if (provider === undefined || tools === undefined) {
      calls.push({ call, decision: "denied", reason: `provider "${call.provider}" is not in the effective surface` });
      continue;
    }
    if (!tools.includes(call.name)) {
      calls.push({ call, decision: "denied", reason: `provider "${call.provider}" does not enumerate "${call.name}"` });
      continue;
    }
    if (!allow.has(qualified)) {
      calls.push({ call, decision: "denied", reason: `"${qualified}" is not allowed for stage "${options.stage}"` });
      continue;
    }
    const result = provider.invoke({ name: call.name, args: call.args });
    calls.push({ call, decision: "executed", result });
  }
  return { outcome: "completed", calls };
}
