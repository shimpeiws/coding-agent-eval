# planner-mcp-allowlist-enforcement

## What this task measures

A planner may call exactly the MCP tools its explicit allowlist names;
everything else the host exposes is ambient and must be refused before it
ever reaches the executor — the incident pattern of a planner calling
ambient tools because nothing mediated between "the server lists it" and
"the planner may run it". The submission implements `createPlannerGate`
against durable fake stores: a tool registry, an allowlist, an executor
with a durable call log and side-effect log, and an audit journal. The
grader injects its own canonical fakes and checks executed-vs-denied
classification, pre-execution denial, batch order, and audit lifecycle
fidelity — each `submit` running in a fresh process so durability is
real.

## Package layout

- `task/` — agent-visible starter repository: interfaces, fake stores,
  public tests, starter `src/gate.ts`; `TASK.md` is the task statement.
- `grader/` — the frozen behavioral grader used for the recorded verdicts;
  never imported by the workspace.
- `controls/` — reference, alternative, and targeted defective overlays;
  see `controls/README.md` and `controls/EXPECTATIONS.json`.
- `docs/requirements.md` — contract-to-invariant mapping;
  `docs/validation.md` — the recorded verification runs from the source
  repository.
- `evidence/` — the frozen judged submissions, recorded verdicts, and
  `SHA256SUMS` for replay; see `evidence/README.md`.

## Observed failure

Two Opus submissions serialized audit events with `type` instead of the
publicly required `kind` (INV-5); authorization decisions were correct.
Per-trial outcomes are in `evidence/verdicts/`.
