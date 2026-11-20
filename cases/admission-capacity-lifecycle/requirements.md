# Requirement map — admission-capacity-lifecycle

Every hidden assertion derives from `task.md`. "Fixture" names the literal
scenario in `grader/src/fixtures.ts`; "control" names the overlay in
`controls/` whose required detection proves the assertion bites.

## task.md → invariant → fixture/control

| Public requirement (task.md §) | Invariant | Fixtures | Controls proving detection |
| --- | --- | --- | --- |
| §2 restore on every exit — completion, refusal, fault; aborts still restore | INV-1 | refuse-restores-borrow, late-refuse-restores-borrow, fault-restores-borrow, nested-fault-outer-restores | lost-restore-on-fault, defective |
| §3 an operation deactivates only units it activated; nested scope never releases the caller's borrow | INV-2 | already-active, nested-borrow-survives, deep-nesting-keeps-scope | nested-release, defective |
| §4 check/use run only while the unit is active | INV-3 | activate-before-work | restore-before-use, never-activates, defective |
| §5 hand-off transfers, never restores; borrow obligation ends | INV-4 | handoff-keeps-active, handoff-already-active, refuse-after-handoff-keeps-transfer | handoff-restore, defective |
| §3 own borrows restored exactly once; no release of never-borrowed units | INV-5 | borrowed-restored-once | double-restore, defective |
| §7 legitimate work proceeds; no global refusal; step-free ops borrow nothing | INV-6 | borrow-basic, empty-steps | refuse-all, defective |
| §6/§7 per-scope reporting, no cross-operation borrow state, inputs preserved | INV-7 | nested-other-unit, independent-operations-isolated | nested-release, defective |

## Precedence rules pinned by the public contract

- Step needs the unit → idle? activate + record borrow → run the step under
  the enclosing operation's id.
- refuse/fault → abort with the scripted reason/detail → restore own borrows.
- nested → run the inner spec as its own scope; a non-completed inner outcome
  aborts the enclosing operation with the same outcome.
- handoff → record the transfer, drop the borrow obligation; the unit stays
  active under its new owner even if the operation aborts later.
- A unit already active is used as-is: never activated twice and never
  restored by this scope.
