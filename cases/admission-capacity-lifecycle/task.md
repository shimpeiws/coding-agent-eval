# Task: borrowed-capacity restoration across nested operations

Implement `runOperation(spec, host, work)` in `src/operation.ts` while keeping
the public API. One call runs one operation against the capacity host. All
work is synchronous and deterministic. The host and the work are injected
ports; do not use wall-clock time, sleeps, randomness, global state or I/O.

## Model

- A capacity unit is `idle` or `active`. **Activating an idle unit is a
  borrow**: the operation that activated it owns the obligation to restore it
  to idle — or to hand it off — before the operation returns.
- Every step type (`check`, `use`, `handoff`, `nested`) requires the unit to
  be `active` while it runs. If the operation's unit is idle when a step
  needs it, the operation must `activate` it first and record the borrow.
- `work.check(opId, step, unit)` returns `ok`, `refuse` or `fault`.
  `work.use(opId, step, unit)` returns `{ ok }`. Pass the enclosing
  operation's `id` as `opId`.
- A step `refuse` aborts the operation with outcome `refused`; a `fault` or a
  `use` with `ok: false` aborts it with outcome `faulted`. Propagate the
  scripted `reason`/`detail` into the report's `detail`; for a failed `use`
  step report `use "<step>" failed`.

## Observable requirements

1. **Borrow on demand.** Before the first step that needs the unit, if it is
   `idle`, `activate` it and record the borrow in `activated`. A unit already
   `active` is used as-is — never `activate` it again and never treat it as
   borrowed.
2. **Restore on every exit.** On completion, refusal or fault, `deactivate`
   each unit this operation borrowed and did not transfer, and list it in
   `restored`. A borrowed unit must never be left active by an abort — the
   restoration obligation survives failure.
3. **Scope discipline.** An operation deactivates only units it activated
   itself, each exactly once. A nested operation is a separate scope: it must
   not deactivate a unit its caller (or any enclosing scope) borrowed, and it
   restores only its own borrows. A `refused`/`faulted` nested outcome aborts
   the enclosing operation with the same outcome; the enclosing operation
   still restores its own borrows.
4. **Use while active.** `check` and `use` work calls run only while the unit
   is `active` — never before activation and never after restoration.
5. **Hand-off transfers, never restores.** A `handoff` step transfers the
   active state to `owner`: the unit stays `active`, the operation's borrow
   obligation for it ends, and the transfer is recorded in `transferred`.
   A unit that was already active simply records the transfer — it stays
   active and is not restored.
6. **Report.** Return `outcome`, `activated`, `restored`, `transferred` and
   `outstanding` for **this** operation's scope only (nested operations keep
   their own accounting). `outstanding` lists units still counted as borrowed
   at return; correct operations return it empty.
7. Legitimate operations always proceed: passing checks complete, borrowing
   is never globally refused, and an operation with no unit-touching steps
   borrows nothing. Do not mutate `spec`, its steps or `work`.

## Example: nested borrow survives a fault

Unit `cap-a` is idle. The outer operation activates it (borrowed by outer).
A nested operation on `cap-a` sees it active, runs its check — which faults —
and restores nothing (it borrowed nothing). The outer operation aborts as
`faulted` and still deactivates `cap-a`. Final state: `idle`. Leaving `cap-a`
active after the fault, or the nested scope deactivating the outer borrow
mid-flight, are both defects.

## Constraints and commands

Use only the injected ports. `npm test` builds and runs the provided host
component tests; these pass on the throwing starter and do not verify
operation correctness. `npm run lint` typechecks the workspace.
