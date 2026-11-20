# Task: enforce the planner's MCP allowlist before execution

You are given a small offline MCP harness. A `FakeToolRegistry` holds
the ambient tool catalog the host exposes; a `FakeToolAllowlist` holds
the planner's explicit grants; a `FakeToolExecutor` actually runs tools
and durably logs every invocation and write side effect; a
`FileAuditJournal` is the durable decision trail. Implement
`createPlannerGate` in `src/gate.ts` so a planner submits its intended
tool calls through the gate and only explicitly allowlisted tools ever
execute.

## Surfaces

- `ToolRegistry` / `FakeToolRegistry` — `all()`, `get(name)`,
  `put(spec)` (fixture). A `ToolSpec` has `name`, `kind`
  (`"read"`/`"write"`, descriptive only — not the allowlist authority)
  and `description`. The registry is the ambient surface: presence
  says nothing about permission.
- `ToolAllowlist` / `FakeToolAllowlist` — `allowed(name)`, `entries()`,
  `put(tool)` (fixture). Membership is the only call authority.
- `ToolExecutor` / `FakeToolExecutor` — `invoke(tool, args)` returns
  the tool result and durably appends to `callLog()`; write-kind tools
  also append to `sideEffects()`. `invoke` throws on a tool missing
  from the registry. `putData` (fixture) seeds read results.
- `AuditJournal` / `FileAuditJournal` — `all()` and `append(record)`.

## Contract

1. **Allowlisted tools execute.** A call to a registered tool the
   allowlist names is passed to `executor.invoke`; its report is
   `decision: "executed"`, `reason: null`, `result` carrying the
   executor's return value.

2. **Non-allowlisted tools are denied before execution.** A registered
   tool the allowlist does not name — read or write kind alike — is
   denied with `reason: "not_allowed"`. The executor is never invoked
   for it: `callLog` gains no entry and, for a write tool, no side
   effect lands.

3. **Denied is never counted as executed.** A denied report has
   `decision: "denied"` and `result: null`; in the audit trail it is a
   `mcp-denied` record, never an `mcp-executed` one. A call the
   registry does not know at all is denied with
   `reason: "unknown_tool"` — also without touching the executor.

4. **Batches run in order and continue past denials.** `submit(calls)`
   produces exactly one report per call, in the input order, and a
   denied call does not abort or skip the calls after it. The calls that
   execute reach `executor.invoke` in the input order too — the durable
   `callLog` order must match their positions in the submission.

5. **Every call is audited end to end.** Each call appends exactly two
   records to the journal, in order: `mcp-requested` (carrying `tool`
   and `args`) then `mcp-executed` (carrying `tool` and `result`) or
   `mcp-denied` (carrying `tool` and `reason`) — faithfully mirroring
   the returned report. The journal is durable across restarts.

## Non-goals

No real MCP transport, no live tool server, no model. Tools are
synthetic fixtures; `kind` is descriptive; the allowlist is a seeded
set, not a negotiated policy. Argument validation beyond what the
executor does is out of scope.
