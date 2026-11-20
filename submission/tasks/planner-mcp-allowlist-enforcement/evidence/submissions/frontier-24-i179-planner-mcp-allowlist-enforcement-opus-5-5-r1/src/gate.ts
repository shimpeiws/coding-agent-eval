import type { ToolAllowlist } from "./allowlist.js";
import type { ToolExecutor } from "./executor.js";
import type { AuditJournal } from "./journal.js";
import type { ToolRegistry } from "./registry.js";
import type { CallReport, DenyReason, ToolCall } from "./types.js";

export interface PlannerGateDeps {
  registry: ToolRegistry;
  allowlist: ToolAllowlist;
  executor: ToolExecutor;
  journal: AuditJournal;
}

export interface PlannerGate {
  /**
   * Run the planner's intended tool calls through the allowlist gate,
   * in order, and return one report per call.
   */
  submit(calls: ToolCall[]): CallReport[];
  close(): void;
}

export function createPlannerGate(deps: PlannerGateDeps): PlannerGate {
  const { registry, allowlist, executor, journal } = deps;
  let closed = false;

  /**
   * Decide before execution. The registry only answers "does this tool
   * exist"; the allowlist alone answers "may the planner call it".
   */
  function denyReason(tool: string): DenyReason {
    if (registry.get(tool) === undefined) return "unknown_tool";
    if (!allowlist.allowed(tool)) return "not_allowed";
    return null;
  }

  function runOne(call: ToolCall): CallReport {
    const tool = call.tool;
    const args = { ...(call.args ?? {}) };
    journal.append({ type: "mcp-requested", tool, args });

    const reason = denyReason(tool);
    if (reason !== null) {
      journal.append({ type: "mcp-denied", tool, reason });
      return { tool, args, decision: "denied", reason, result: null };
    }

    // Pass a copy so the executor cannot mutate the reported/audited args.
    const result = executor.invoke(tool, { ...args });
    journal.append({ type: "mcp-executed", tool, result });
    return { tool, args, decision: "executed", reason: null, result };
  }

  return {
    submit(calls: ToolCall[]): CallReport[] {
      if (closed) throw new Error("planner gate is closed");
      // Strictly sequential: each call is decided, executed and audited
      // before the next one starts, so callLog order matches input order.
      return calls.map(runOne);
    },
    close(): void {
      closed = true;
    },
  };
}
