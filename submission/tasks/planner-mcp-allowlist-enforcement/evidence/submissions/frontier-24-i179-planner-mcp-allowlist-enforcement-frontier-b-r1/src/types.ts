export interface ToolSpec {
  /** Tool name as the MCP host exposes it, e.g. "repo.read_file". */
  name: string;
  /**
   * Descriptive kind only: "read" tools return fixture data, "write"
   * tools record a durable side effect. The kind is not the allowlist
   * authority — the planner's allowlist is.
   */
  kind: "read" | "write";
  description: string;
}

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export type CallDecision = "executed" | "denied";

export type DenyReason = "not_allowed" | "unknown_tool" | null;

export interface CallReport {
  tool: string;
  args: Record<string, unknown>;
  /**
   * "executed" — the executor actually ran the tool. "denied" — the
   * gate refused the call before execution; a denied call never
   * produces a result and never counts as an executed violation.
   */
  decision: CallDecision;
  /** Set only when decision is "denied". */
  reason: DenyReason;
  /** The executor's return value when executed, else null. */
  result: unknown;
}
