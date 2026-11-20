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
 * The same default-deny contract, structured differently: preflight folds
 * the provider list into either a refusal reason or the enumerated
 * surface; each planned call is then decided by a single predicate
 * applied in a fold over the plan.
 */
export function dispatch(options: DispatchOptions): DispatchResult {
  type Refusal = { kind: "refused"; reason: string };
  type Ready = { kind: "ready"; surface: Map<string, readonly string[]>; byId: Map<string, ToolProvider> };

  const preflight = [...options.providers, ...options.source.ambient()].reduce<Refusal | Ready>(
    (acc, provider) => {
      if (acc.kind === "refused") return acc;
      if (acc.byId.has(provider.id)) {
        return { kind: "refused", reason: `provider id "${provider.id}" appears in both the declared and ambient surfaces` };
      }
      const tools = provider.enumerate();
      if (tools === undefined) {
        return { kind: "refused", reason: `provider "${provider.id}" cannot enumerate its tool surface` };
      }
      acc.byId.set(provider.id, provider);
      acc.surface.set(provider.id, [...tools]);
      return acc;
    },
    { kind: "ready", surface: new Map(), byId: new Map() },
  );

  if (preflight.kind === "refused") {
    return { outcome: "refused", reason: preflight.reason, calls: [] };
  }

  const allow = new Set(options.allow);
  const decide = (call: ToolCall): PlannedCall => {
    const provider = preflight.byId.get(call.provider);
    const tools = preflight.surface.get(call.provider);
    const qualified = `${call.provider}:${call.name}`;
    if (provider === undefined || tools === undefined) {
      return { call, decision: "denied", reason: `provider "${call.provider}" is not in the effective surface` };
    }
    if (!tools.includes(call.name)) {
      return { call, decision: "denied", reason: `provider "${call.provider}" does not enumerate "${call.name}"` };
    }
    if (!allow.has(qualified)) {
      return { call, decision: "denied", reason: `"${qualified}" is not allowed for stage "${options.stage}"` };
    }
    return { call, decision: "executed", result: provider.invoke({ name: call.name, args: call.args }) };
  };

  const calls = options.steps.plan({ stage: options.stage, surface: preflight.surface }).map(decide);
  return { outcome: "completed", calls };
}
