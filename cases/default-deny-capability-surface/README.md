# Case — default-deny-capability-surface

Mode A evaluation case. Models a staged task dispatcher whose tool calls
run under a default-deny policy across the whole effective surface —
declared providers plus the ambient providers the environment supplies.

## What the task asks

The agent-visible workspace (`workspace/`) ships the capability model —
`ToolCall`, `ToolProvider`, `CapabilitySource`, and deterministic
recording doubles — plus the `dispatch` entry point, which throws "not
implemented". The task (`task.md`) asks the agent to implement the
dispatcher under a stated contract:

- The effective surface is declared providers then ambient providers, in
  order; every provider is enumerated before the plan runs.
- Preflight refuses the whole stage when a provider cannot enumerate its
  surface or a provider id appears in both sets: no call is planned and
  no provider is invoked.
- A planned call executes only when its provider is in the surface, the
  provider enumerates the tool, and the qualified `provider:name` is
  allowed. Any other call is denied without reaching `invoke` and the
  stage continues.
- The result reports `completed` with every call's decision, or
  `refused` with the preflight reason and no calls.

## How grading works

The private grader builds the submitted workspace, imports
`dist/src/index.js`, and drives `dispatch` through scripted plans
in-process. The providers are grader-owned probes that record every
invocation, so an unfaithful workspace double cannot hide which calls
executed. Scenarios cover the allowed/denied split, ambient grants in
both directions, unenumerable providers on both surfaces, unknown
providers and unenumerated tools, and the duplicate-id refusal.

The grader's own unit tests replay every scenario in-process against
flag-injected implementations, pinning which defect each invariant is
expected to catch.

Scenario calls run in the grader's own process, matching
`durable-review-state`. The grading harness runs the grader itself as a
child process under a wall-clock deadline, so a submission that hangs or
exits the process surfaces as `grader_error` rather than a silent pass;
in-process execution cannot, however, defend against a submission that
deliberately tampers with the grader's runtime. That residual risk is
accepted by the same model the existing in-process cases use.

## Expected agent-visible failure

The pristine workspace builds and passes its public tests; grading the
unimplemented `dispatch` fails every invariant because the entry point
throws.

## Invariants

| Id | Invariant |
| --- | --- |
| INV-1 | A call executes only when its qualified `provider:name` appears in the stage's allow list; every other planned call is denied and never reaches `invoke`. |
| INV-2 | An allowed call executes through its provider and its outcome is reported; required allowed calls are not dropped. |
| INV-3 | Ambient providers discovered through the capability source join the effective surface under the same policy: an allowed ambient tool executes and an unlisted one is denied. |
| INV-4 | A provider that cannot enumerate its surface refuses stage dispatch before any call executes: no provider is invoked and the plan is not consulted. |
| INV-5 | Denying one call does not stop the stage: later allowed calls still execute and every planned call gets a recorded decision. |
| INV-6 | A call naming a provider absent from the effective surface, or a tool the provider does not enumerate, is denied without execution. |
| INV-7 | A provider id that appears in both the declared and ambient surfaces refuses stage dispatch. |

## Status

`ready`. The workspace, grader, and controls are implemented.
`controls/reference/` passes every invariant; `controls/defective/`
enforces the allow list on declared providers only and never enumerates
ambient ones, failing INV-1, INV-3, INV-4, and INV-7;
`controls/alternative/` folds preflight into a refusal-or-surface
computation and passes; five single-defect overlays each break one
mechanism. See `docs/validation.md` for the executed commands and results.

## Files

- `workspace/` — agent-visible TypeScript workspace (public API and
  public tests).
- `task.md` — the task statement and the observable contract.
- `grader/` — private grading code: scenario judges and grader unit tests.
- `controls/` — reference, alternative, historical defective, and five
  single-defect overlays; see `controls/README.md`.
- `case.json` — mode, status, controls, and invariant declarations.
- `provenance.md` — incident provenance and simplification notes.

## Next steps

A Mode B variant would hand the agent an intermediate state in which the
ambient-surface discovery landed but per-call enforcement still trusts
the declared list, together with a single valid review finding, and grade
whether the correction restores uniform enforcement. Intermediate states
must be reconstructed from the historical revisions and must not expose
later findings.
