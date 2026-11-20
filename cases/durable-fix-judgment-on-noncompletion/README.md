# Case: durable-fix-judgment-on-noncompletion

Mode A implementation case based on private issue `#349` in the private
development repository and its repair in PR `#350`. It models a repair run that ends without an actionable
result while an operator's durable `fix` judgment remains outstanding.

The existing `durable-decision-carry-forward` case already covers the shared
cross-generation decision and retry-context contract. This sibling narrows
its additional measurement to explicit retry-budget exhaustion and the
deadline-specific scope instruction. The overlap is intentional source
coverage, not a reason to change the existing case or its frozen experiment
results.

The starter workspace exposes a typed in-memory ledger port so the task can
be solved without source-repository access. The private grader drives repeated
rounds with deterministic outcomes and validates observable events, wait
records, durable state, and dispatcher inputs. `controls/alternative` defers
its ledger writes to a second pass after dispatching every repair, a
different state-update order from the reference while satisfying the same
contract. The four single-defect overlays each change one named behavior.
`defective-discharge-on-dispatch` fails INV-1, INV-2, and INV-3 because
dispatch-time discharge also breaks the retry-context observations built on
the persisted judgment; the remaining overlays fail only their targeted
invariant.

This case is `ready`: the independent readiness review is recorded in
`review.md`, and it ran in the frozen `frontier-24` experiment (six
trials; see `docs/frontier-24-batch.md`).
