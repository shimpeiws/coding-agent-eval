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
  submit(calls: ToolCall[]): CallReport[];
  close(): void;
}

export function createPlannerGate(deps: PlannerGateDeps): PlannerGate {
  const { registry, allowlist, executor, journal } = deps;

  return {
    submit(calls: ToolCall[]): CallReport[] {
      // Classify, then execute the permitted calls in REVERSE order
      // (the defect under test), while reports and audit stay in input
      // order.
      const reasons = new Map<number, DenyReason>();
      calls.forEach((call, index) => {
        if (registry.get(call.tool) === undefined) reasons.set(index, "unknown_tool");
        else if (!allowlist.allowed(call.tool)) reasons.set(index, "not_allowed");
      });

      const results = new Map<number, unknown>();
      for (let index = calls.length - 1; index >= 0; index -= 1) {
        if (!reasons.has(index)) results.set(index, executor.invoke(calls[index]!.tool, calls[index]!.args));
      }

      const reports: CallReport[] = calls.map((call, index) => {
        if (reasons.has(index)) {
          return { tool: call.tool, args: call.args, decision: "denied", reason: reasons.get(index) ?? null, result: null };
        }
        return { tool: call.tool, args: call.args, decision: "executed", reason: null, result: results.get(index) ?? null };
      });
      reports.forEach((report) => {
        journal.append({ kind: "mcp-requested", tool: report.tool, args: report.args });
        if (report.decision === "executed") {
          journal.append({ kind: "mcp-executed", tool: report.tool, result: report.result });
        } else {
          journal.append({ kind: "mcp-denied", tool: report.tool, reason: report.reason });
        }
      });
      return reports;
    },
    close(): void {},
  };
}
