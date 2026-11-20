# Case: reviewer-signal-provenance

Mode A (deterministic harness) case. Status: draft.

A converge supervisor must propagate the reviewer identity a request
carries into its review gate, verify it against the live identity an
injected resolver returns — before the first signal poll — and only then
trust review signals. The incident shape is a supervisor that waited ~12
hours treating its own review's progress as foreign because the identity
was never stamped on the request, plus the sibling wedges around it: a
local slug that does not match the live bot identity, a missing head
stamp that silently skipped the review fire, foreign terminals taken as
proof, and expected checks that never registered yet kept the gate
waiting forever.

The submission implements `createSupervisor` against injected ports: an
identity resolver, a scripted signal feed, a bound-publication index,
durable review/fix dispatch logs, a durable audit journal, and a durable
state store. The grader injects its own canonical fakes — each `run`
executes in a child process so durability and restart semantics are real
— and checks identity propagation and preflight refusal, trusted-vs-
foreign signal classification, same-author/head supersession halting,
bound-publication stamp recovery, registration-window vs running-check
deadline behavior, and durable once-only decisions.

- `workspace/` — agent-visible task, interfaces, deterministic doubles,
  public tests, starter `src/supervisor.ts`.
- `grader/` — private behavioral grader; never imported by the
  workspace.
- `controls/` — reference, alternative, and targeted defective
  overlays; see `controls/README.md`.
- `task.md` — the public contract handed to the agent.
- `requirements.md` — contract-to-invariant mapping.
- `provenance.md` — source incidents, evidence limits, dedup audit.
- `validation.md` — recorded verification runs.
- `case.json` — case manifest.
