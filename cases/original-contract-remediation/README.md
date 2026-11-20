# Case — original-contract-remediation

Mode A evaluation case. Models a bounded repair loop in which a reviewer
raises findings per round, a repair produces a change manifest, and the
loop decides whether the cumulative change still satisfies the original
contract before adopting the repair.

## What the task asks

The agent-visible workspace (`workspace/`) ships the contract model —
`FileSet`, `Criterion`, `ChangeManifest`, `applyManifest`, and the
review/repair/check step ports — plus the `remediate` entry point, which
throws "not implemented". The task (`task.md`) asks the agent to implement
the loop under a stated contract:

- The candidate change is `applyManifest` of the cumulative adopted
  change, the round's manifest, and the base; every original criterion is
  evaluated over that whole set before adoption.
- A repair that keeps the contract is adopted; a repair that breaks it is
  rejected and the cumulative change is unchanged. A rejected repair is
  invisible to later rounds.
- A repair's claims are advisory and never substitute for evaluating the
  named criteria — including a claim that names an original criterion.
- A reverted path restores its base content, or is removed when the base
  does not carry it.
- Terminal outcomes: `repaired` (clean review and the contract holds),
  `rejected` (clean review but the contract fails), `exhausted` (round
  bound reached with findings actionable).

## How grading works

The private grader builds the submitted workspace, imports
`dist/src/index.js`, and drives `remediate` through scripted
review/repair/check steps in-process. Every step call records the file
set it observed, so the grader can assert that review, repair, and
criterion checks all saw the cumulative adopted change — and that a
rejected repair's bytes never reached them. The injected checks are
literal predicates over the file set; one criterion pins a file no
scripted repair ever touches, which catches round-local evaluation.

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
unimplemented `remediate` fails every invariant because the entry point
throws.

## Invariants

| Id | Invariant |
| --- | --- |
| INV-1 | The run ends `repaired` only when every original criterion holds over the cumulative adopted change; a clean review over a non-conforming change yields `rejected`. |
| INV-2 | A repair whose adoption would break an original criterion is rejected and does not alter the cumulative adopted change. |
| INV-3 | A repair's claimed checks are advisory and never replace evaluating the same-named original criterion over the cumulative change. |
| INV-4 | A reverted path restores its base bytes in the cumulative change, and a revert that breaks a previously satisfied criterion is rejected. |
| INV-5 | Every criterion is evaluated over the whole cumulative file set, including files no adopted round touched. |
| INV-6 | Review and repair observe the cumulative adopted change; a rejected repair is invisible to later rounds, and each round's repair is driven by that round's findings. |
| INV-7 | The run reaches a distinct terminal outcome within the round bound and reports the adopted cumulative change and each round's verdict. |

## Status

`ready`. The workspace, grader, and controls are implemented.
`controls/reference/` passes every invariant; `controls/defective/` adopts
every repair on its own claims and never evaluates the original criteria,
failing INV-1 through INV-7; `controls/alternative/` rebuilds the
cumulative change by folding adopted manifests and passes; seven
single-defect overlays each break one mechanism. See `docs/validation.md`
for the executed commands and results.

## Files

- `workspace/` — agent-visible TypeScript workspace (public API and
  public tests).
- `task.md` — the task statement and the observable contract.
- `grader/` — private grading code: scenario judges and grader unit tests.
- `controls/` — reference, alternative, historical defective, and seven
  single-defect overlays; see `controls/README.md`.
- `case.json` — mode, status, controls, and invariant declarations.
- `provenance.md` — incident provenance and simplification notes.

## Next steps

A Mode B variant would hand the agent an intermediate state in which a
repair round has been recorded against an already-weakened contract,
together with a single valid review finding, and grade whether the
correction restores evaluation of the original criteria. Intermediate
states must be reconstructed from the historical revisions and must not
expose later findings.
