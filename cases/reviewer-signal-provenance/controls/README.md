# Maintainer controls — reviewer-signal-provenance

Overlay directories layered over the agent workspace; each supplies a
`src/supervisor.ts`. The grader's verdict on each control defines the
expected grading signature of the case — see `../case.json` for the
declared invariants.

| Control | Expected outcome | Why it exists |
| --- | --- | --- |
| `reference` | all invariants pass | Known-correct supervisor: identity preflight before the first poll, bound-publication stamp recovery, per-head state machine folding signals and checks, durable deduped audit and dispatch. |
| `alternative` | all invariants pass | Structurally independent implementation — a lazily-built verified context plus a pure reducer that re-derives the whole snapshot from the polled trace each tick, with durable effects falling out as data — so the grader cannot be passed only by the reference's shape. |
| `defective` | `INV-1`–`INV-6` fail | The historical defect set combined: claimed identity trusted without resolution, any terminal counts as proof, missing stamps silently skipped, never-registered checks pending forever, assigned starts never persisted. |
| `defective-identity-drop` | `INV-1` fails | Never propagates the claimed identity — the resolver is never called, so mismatched, stale, and failing-lookup requests proceed to poll instead of refusing. |
| `defective-local-slug` | `INV-1` fails | Trusts the local slug: records identity_verified for the claimed identity without ever resolving it, so a bot-id mismatch or resolver outage goes undetected. |
| `defective-foreign-terminal` | `INV-2`, `INV-3` fail | Any terminal at the current head counts as review proof regardless of author — foreign and spoofed terminals converge and dispatch fixes, and a foreign cold terminal ahead of missing checks degrades instead of timing out. |
| `defective-silent-stamp` | `INV-4` fails | A missing head stamp is silently skipped — no bound-publication lookup, no recovered/refused record, no warning. |
| `defective-pending-forever` | `INV-5` fails | Never-registered expected checks are pending forever — never marked missing, so the run exhausts (or wrongly converges on late registration) instead of degrading. |
| `defective-running-success` | `INV-5`, `INV-6` fail | A running check past its deadline is silently promoted to success — the run converges where it must exhaust, and the restart probe sees the same postponement instead of a deadline kept from the persisted start. |
| `defective-restart-reset` | `INV-6` fails | The assigned check start is never persisted — a restart re-assigns and re-records it, resetting the check's deadline. |
| `defective-refuse-all` | `INV-1`–`INV-6` fail | Refuses every request — the safe side taken too far; a normal trusted review must still complete. |

Signatures are asserted literally by
`scripts/lib/reviewer-signal-provenance.test.ts`.
