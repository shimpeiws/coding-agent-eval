# Validation — durable-fix-judgment-on-noncompletion

Validation is deterministic and uses only in-memory stores and scripted repair
outcomes. The `reference` and `alternative` overlays must pass all five
invariants. The combined historical defect must fail its affected invariants.
Each single-defect overlay must fail the invariants its change breaks:
discharge-on-dispatch fails INV-1, INV-2, and INV-3, forget-retry-context and
deadline-blind-retry fail INV-2, and rehalt-on-budget fails INV-4.
The starter compiles and passes only the public API smoke tests, then fails the
private behavioral grade. Replaying the reference in a fresh grader process
must produce the same invariant report.

No live provider, network, GitHub, clock sleep, random input, or credential is
used. No experiment plan or historical result is changed.
