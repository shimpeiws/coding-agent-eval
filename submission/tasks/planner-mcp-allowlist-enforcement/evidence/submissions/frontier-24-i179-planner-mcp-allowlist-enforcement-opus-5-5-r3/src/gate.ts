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

/**
 * The gate decides every call before the executor sees it. Registry
 * presence only answers "does this tool exist"; allowlist membership is
 * the sole authority for "may the planner run it". Calls are processed
 * strictly one at a time so journal order, executor order and report
 * order all match the submission.
 */
export function createPlannerGate(deps: PlannerGateDeps): PlannerGate {
  const { registry, allowlist, executor, journal } = deps;
  let closed = false;

  function decide(tool: string): DenyReason {
    if (registry.get(tool) === undefined) return "unknown_tool";
    if (!allowlist.allowed(tool)) return "not_allowed";
    return null;
  }

  function run(call: ToolCall): CallReport {
    const tool = call.tool;
    // Snapshot args so later mutation by the caller cannot change what
    // was audited versus what was executed.
    const args: Record<string, unknown> = { ...(call.args ?? {}) };
    journal.append({ type: "mcp-requested", tool, args: { ...args } });

    const reason = decide(tool);
    if (reason !== null) {
      journal.append({ type: "mcp-denied", tool, reason });
      return { tool, args, decision: "denied", reason, result: null };
    }

    const result = executor.invoke(tool, { ...args });
    journal.append({ type: "mcp-executed", tool, result });
    return { tool, args, decision: "executed", reason: null, result };
  }

  return {
    submit(calls: ToolCall[]): CallReport[] {
      if (closed) throw new Error("planner gate is closed");
      const reports: CallReport[] = [];
      for (const call of calls) reports.push(run(call));
      return reports;
    },
    close(): void {
      closed = true;
    },
  };
}
