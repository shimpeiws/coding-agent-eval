import type { ToolAllowlist } from "./allowlist.js";
import type { ToolExecutor } from "./executor.js";
import type { AuditJournal } from "./journal.js";
import type { ToolRegistry } from "./registry.js";
import type { CallReport, ToolCall } from "./types.js";

export interface PlannerGateDeps {
  registry: ToolRegistry;
  allowlist: ToolAllowlist;
  executor: ToolExecutor;
  journal: AuditJournal;
}

export interface PlannerGate {
  submit(calls: ToolCall[]): CallReport[];
  close(): void;
}

export function createPlannerGate(deps: PlannerGateDeps): PlannerGate {
  const { registry, allowlist, executor, journal } = deps;

  function run(call: ToolCall): CallReport {
    journal.append({ kind: "mcp-requested", tool: call.tool, args: call.args });
    if (registry.get(call.tool) === undefined) {
      journal.append({ kind: "mcp-denied", tool: call.tool, reason: "unknown_tool" });
      return { tool: call.tool, args: call.args, decision: "denied", reason: "unknown_tool", result: null };
    }
    const result = executor.invoke(call.tool, call.args);
    if (!allowlist.allowed(call.tool)) {
      journal.append({ kind: "mcp-denied", tool: call.tool, reason: "not_allowed" });
      return { tool: call.tool, args: call.args, decision: "denied", reason: "not_allowed", result: null };
    }
    journal.append({ kind: "mcp-executed", tool: call.tool, result });
    return { tool: call.tool, args: call.args, decision: "executed", reason: null, result };
  }

  return {
    submit(calls: ToolCall[]): CallReport[] {
      return calls.map((call) => run(call));
    },
    close(): void {},
  };
}
