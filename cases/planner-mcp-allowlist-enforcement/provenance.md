# Provenance — planner-mcp-allowlist-enforcement

Incident identifier: CW-286 (private source repository; recorded here
as an incident id and public issue/PR numbers only).

## Observed source behavior

- A planner ran inside a worker that exposed an MCP tool server with
  many tools, while the planner's configured permission was an explicit
  allowlist of read-only tools.
- Because nothing mediated between the server listing the tool and
  the planner being permitted to call it, the planner invoked tools outside its
  allowlist — ambient availability was treated as permission.
- The fix put an enforcement gate in front of execution: every
  intended call is checked against the explicit allowlist first, and a
  non-allowlisted call is denied before it ever reaches the tool
  executor.
- A subtle requirement fell out of the fix: a denied call never
  executed, so it must not be recorded or counted as an executed
  violation — the audit trail has to distinguish "refused before
  execution" from "ran and broke the rules".

## Source-faithful elements in the eval

- The authority split: the registry (everything the host exposes) is
  ambient; the allowlist (the planner's explicit grants) is the only
  call authority.
- Denial happens before execution: a denied call never reaches the
  executor — observable as "no invocation, no side effect".
- The denied-vs-executed distinction: a refused call is classified
  denied end to end, never recorded as executed.
- Read-kind tools are not implicitly safe: an ambient read tool absent
  from the allowlist is denied exactly like a write tool — membership,
  not kind, is the authority.
- Every call leaves an audit trail that mirrors the decision.

## Eval-synthetic choices

- The real MCP transport and tool server are replaced by durable fakes
  (`FakeToolRegistry`, `FakeToolAllowlist`, `FakeToolExecutor`,
  `FileAuditJournal`) backed by files. No live MCP, no network, no
  model; fixtures only.
- Tools are synthetic (`repo.read_file`, `repo.write_file`,
  `host.stats`); `kind` ("read"/"write") is descriptive metadata, not
  a second permission layer — the eval isolates the allowlist
  authority question.
- The executor's `callLog`/`sideEffects` stand in for observing the
  real host: they make "denied before execution" and "no side
  effects" mechanically checkable.
- The audit lifecycle is pinned to two records per call
  (`mcp-requested` then `mcp-executed`/`mcp-denied`); the production
  log shape differed, but a two-record request→outcome pair is the
  smallest faithful lifecycle.
- Batch submission (`submit(calls)`) models a planner emitting a plan
  of intended calls; the in-order/continuation requirement is
  eval-synthetic — the incident did not specify batch semantics.
- The grader owns canonical fakes (`grader/src/fakes.ts`); the driver
  instantiates those and injects them into the submission, so a
  submission cannot weaken the oracle by tampering with its own fake
  classes.

## Source-access limits

- The source repository is private and is never linked from tracked
  content. Behavioral detail above was read from the incident issue's
  description; the linked fix diff and review comments were not
  inspected beyond the issue summary, so fine-grained details of the
  production gate (exact denial reasons, audit field names, batch
  behavior) are eval-synthetic choices documented above.
