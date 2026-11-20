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
  /**
   * Run the planner's intended tool calls through the allowlist gate,
   * in order, and return one report per call.
   */
  submit(calls: ToolCall[]): CallReport[];
  close(): void;
}

export function createPlannerGate(deps: PlannerGateDeps): PlannerGate {
  return {
    submit(calls) {
      const reports: CallReport[] = [];

      for (const { tool, args } of calls) {
        deps.journal.append({ kind: "mcp-requested", tool, args });

        if (deps.registry.get(tool) === undefined) {
          const reason = "unknown_tool";
          deps.journal.append({ kind: "mcp-denied", tool, reason });
          reports.push({ tool, args, decision: "denied", reason, result: null });
          continue;
        }

        if (!deps.allowlist.allowed(tool)) {
          const reason = "not_allowed";
          deps.journal.append({ kind: "mcp-denied", tool, reason });
          reports.push({ tool, args, decision: "denied", reason, result: null });
          continue;
        }

        const result = deps.executor.invoke(tool, args);
        deps.journal.append({ kind: "mcp-executed", tool, result });
        reports.push({ tool, args, decision: "executed", reason: null, result });
      }

      return reports;
    },
    close() {},
  };
}
