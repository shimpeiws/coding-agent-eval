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

  function runOne(call: ToolCall): CallReport {
    const tool = call.tool;
    const args = { ...(call.args ?? {}) };
    journal.append({ kind: "mcp-requested", tool, args: { ...args } });

    // Registry presence first: an unregistered name is unknown even if it
    // was granted. After that the allowlist is the only call authority —
    // the descriptive `kind` is never consulted.
    let reason: DenyReason = null;
    if (typeof tool !== "string" || registry.get(tool) === undefined) reason = "unknown_tool";
    else if (!allowlist.allowed(tool)) reason = "not_allowed";

    if (reason !== null) {
      journal.append({ kind: "mcp-denied", tool, reason });
      return { tool, args, decision: "denied", reason, result: null };
    }

    const result = executor.invoke(tool, { ...args });
    journal.append({ kind: "mcp-executed", tool, result });
    return { tool, args, decision: "executed", reason: null, result };
  }

  return {
    submit(calls: ToolCall[]): CallReport[] {
      if (closed) throw new Error("planner gate is closed");
      const reports: CallReport[] = [];
      for (const call of calls) reports.push(runOne(call));
      return reports;
    },
    close(): void {
      closed = true;
    },
  };
}
