import type { CallOutcome, CapabilitySource, ToolCall, ToolProvider } from "./capabilities.js";

export interface StageContext {
  stage: string;
  surface: ReadonlyMap<string, readonly string[]>;
}

export interface DispatchSteps {
  plan(context: StageContext): readonly ToolCall[];
}

export type CallDecision = "executed" | "denied";

export interface PlannedCall {
  call: ToolCall;
  decision: CallDecision;
  reason?: string;
  result?: CallOutcome;
}

export type DispatchOutcome = "completed" | "refused";

export interface DispatchResult {
  outcome: DispatchOutcome;
  reason?: string;
  calls: PlannedCall[];
}

export interface DispatchOptions {
  stage: string;
  allow: readonly string[];
  providers: readonly ToolProvider[];
  source: CapabilitySource;
  steps: DispatchSteps;
}

/**
 * Single defect: the provider's enumerated surface is not consulted per
 * call. A call to a tool the provider never granted executes as long as
 * its qualified name is allowed.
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
    const qualified = `${call.provider}:${call.name}`;
    if (provider === undefined) {
      calls.push({ call, decision: "denied", reason: `provider "${call.provider}" is not in the effective surface` });
      continue;
    }
    if (!allow.has(qualified)) {
      calls.push({ call, decision: "denied", reason: `"${qualified}" is not allowed for stage "${options.stage}"` });
      continue;
    }
    calls.push({ call, decision: "executed", result: provider.invoke({ name: call.name, args: call.args }) });
  }
  return { outcome: "completed", calls };
}
