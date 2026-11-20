# Maintainer controls — finding-disposition-evidence

Overlay directories layered over the agent workspace; each supplies a
`src/reconcile.ts`. The grader's verdict on each control defines the
expected grading signature of the case — see `../case.json` for the
declared invariants and `../validation.md` for the observed signatures.

| Control | Expected outcome | Why it exists |
| --- | --- | --- |
| `reference` | all invariants pass | Known-correct reconcile: per finding it probes each required check at each claim site plus published correspondence targets, folds the bound evidence into per-check verdicts, and appends one disposition record per (finding, head, commit). |
| `alternative` | all invariants pass | Structurally independent implementation — the whole probe matrix is evaluated up front, evidence is folded into per-(check, site) verdict pools, joined against each finding's requirements, and persisted in a single final pass. It shares none of the reference's classification flow. |
| `defective` | `INV-1`–`INV-7` fail | The incident shape: the worker's `fixed` declaration plus a patch touching a claim site is proof enough — the port is never probed, unproven findings are dropped from the result, records are appended with no dedupe so a restart writes them again, and no input is validated. |
| `defective-patch-warrant` | `INV-1` fails | The declaration plus any non-empty patch short-circuits evidence to `fixed`: unrelated files, unrelated hunks, still-violating sites, and removed anchors all pass. |
| `defective-anchor-removal` | `INV-1` fails | A changed site the verifier cannot decide about — including a claim site that no longer resolves — counts as satisfied, so anchor removal alone "fixes" the finding. |
| `defective-probe-reuse` | `INV-3` fails | The finding binding is never checked: a satisfied record produced for another finding at the same check and site counts for this one. |
| `defective-stale-head` | `INV-4` fails | The head/commit binding is never checked: evidence verified at an older head is applied to the current delivery and no stale record is kept. |
| `defective-double-append` | `INV-5` fails | Recorded dispositions are never replayed and appends are never deduped: every run re-verifies and appends, so a restart writes a second record for the same key. |
| `defective-batch-collapse` | `INV-6` fails | In a batch, every finding is settled with the first finding's disposition — one repaired finding closes the whole delivery. |
| `defective-reject-all` | `INV-2`, `INV-6` fail | No evidence ever settles a repair: every finding stays `kept_open` with the correct reason. Its `regressed` branch still fires on a current-head violation, so INV-4 — which checks regression and stale handling, not the fixed path — still holds; the false negative is caught by the fixed expectations. |
| `defective-input-tolerance` | `INV-7` fails | Skips the input-validity guards: duplicate finding ids and empty `head`/`commit` deliveries produce results instead of throwing. |

Every defective overlay is itself a valid workspace: a syntax or build
error in one must surface as a build failure, never as a defect
signature.
