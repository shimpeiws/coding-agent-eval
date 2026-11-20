# Case: planner-mcp-allowlist-enforcement

Mode A (deterministic harness) case. Status: draft.

A planner may call exactly the MCP tools its explicit allowlist names;
everything else the host exposes is ambient and must be refused before
it ever reaches the executor — the incident pattern of a planner
calling ambient tools because nothing mediated between "the server
lists it" and "the planner may run it". The submission implements
`createPlannerGate` against durable fake stores: a tool registry, an
allowlist, an executor with a durable call log and side-effect log,
and an audit journal. The grader injects its own canonical fakes and
checks executed-vs-denied classification, pre-execution denial, batch
order, and audit lifecycle fidelity — each `submit` running in a fresh
process so durability is real.

- `workspace/` — agent-visible task, interfaces, fake stores, public
  tests, starter `src/gate.ts`.
- `grader/` — private behavioral grader; never imported by the
  workspace.
- `controls/` — reference, alternative, and targeted defective
  overlays; see `controls/README.md`.
- `requirements.md` — contract-to-invariant mapping.
- `provenance.md` — source incident, observed vs synthetic decisions.
- `validation.md` — recorded verification runs.
- `case.json` — case manifest.
