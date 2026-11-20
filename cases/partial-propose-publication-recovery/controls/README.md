# Controls for partial-propose-publication-recovery

Every control is an overlay replacing `workspace/src/propose.ts`. The
grader drives each submission through the same scenarios and reports the
invariant set it fails.

| control | intent | expected failed invariants |
| --- | --- | --- |
| `reference` | Reconcile-then-act: verify published record → adopt matching PR → branch check → create; records every attempt. | none (pass) |
| `alternative` | Reconciliation-report driven: a pure `assess` folds remote view + record into a plan applied by one effect step; keeps a durable workDir intent log. | none (pass) |
| `defective` | Historical combined defect: no reconciliation — an existing remote branch is a hard error and the attempt overwrites the publish record, so retries cannot resume and earlier outcomes are lost. | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 |
| `defective-force-push` | Force-pushes its own commit onto a diverged remote branch instead of refusing. | INV-5, INV-6 |
| `defective-duplicate-pr` | Never checks for an existing PR on the head branch: retry after a lost ack creates a second PR, and it publishes next to a foreign PR. | INV-4, INV-5, INV-6, INV-7 |
| `defective-ignore-sha` | PR identity = branch name + marker only; a marked same-named PR at a different commit is claimed as the run's own (branch divergence is still refused). | INV-5, INV-6 |
| `defective-ignore-marker` | PR identity = branch name + head commit only; a same-named PR at the right commit without this run's marker is adopted as the run's own. | INV-5, INV-6 |
| `defective-fixture-overwrite` | Refusals carry the right typed reason, but the code first rewrites the diverged branch or foreign PR through fixture affordances — mutations the op log never sees. | INV-5 |
| `defective-overwrite-record` | Every attempt replaces `history` instead of appending, so earlier dispositions are lost. | INV-6 |
| `defective-silent-drop` | Refusals are returned but never recorded — no durable evidence for a refused retry. | INV-6 |

Expected failure sets are verified empirically by the root regression
test `scripts/lib/partial-propose-publication-recovery.test.ts`; update
this table together with it whenever behavior changes.
