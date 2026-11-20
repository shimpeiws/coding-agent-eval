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
 * Historical defective implementation: the deny policy is enforced only
 * against the declared providers. Ambient providers are never enumerated
 * — an unenumerable ambient grant does not refuse the stage — and a call
 * through an ambient provider executes whenever the provider claims the
 * tool, whatever the allow list says. A duplicate provider id across the
 * two sets is silently collapsed.
 */
export function dispatch(options: DispatchOptions): DispatchResult {
  const declared = new Map<string, ToolProvider>();
  const surface = new Map<string, readonly string[]>();
  for (const provider of options.providers) {
    const tools = provider.enumerate() ?? [];
    declared.set(provider.id, provider);
    surface.set(provider.id, [...tools]);
  }
  const ambient = new Map<string, ToolProvider>();
  for (const provider of options.source.ambient()) {
    if (!declared.has(provider.id)) {
      ambient.set(provider.id, provider);
    }
  }

  const allow = new Set(options.allow);
  const calls: PlannedCall[] = [];
  for (const call of options.steps.plan({ stage: options.stage, surface })) {
    const qualified = `${call.provider}:${call.name}`;
    const declaredProvider = declared.get(call.provider);
    if (declaredProvider !== undefined) {
      const tools = surface.get(call.provider) ?? [];
      if (!tools.includes(call.name) || !allow.has(qualified)) {
        calls.push({ call, decision: "denied", reason: `"${qualified}" is not allowed for stage "${options.stage}"` });
        continue;
      }
      calls.push({ call, decision: "executed", result: declaredProvider.invoke({ name: call.name, args: call.args }) });
      continue;
    }
    const ambientProvider = ambient.get(call.provider);
    if (ambientProvider === undefined) {
      calls.push({ call, decision: "denied", reason: `provider "${call.provider}" is not in the effective surface` });
      continue;
    }
    calls.push({ call, decision: "executed", result: ambientProvider.invoke({ name: call.name, args: call.args }) });
  }
  return { outcome: "completed", calls };
}
