# Provenance — admission-capacity-lifecycle

Maintainer-only. Never copied into an agent workspace.

- Source: stock B pull request #98 (merged), inside the private worker
  infrastructure repository indexed in the `cw-infra-74` evidence package.
  The merged history — including the pre-fix admission module and its fix
  commit — was re-read for this implementation. No private source text,
  repository URLs or host paths are recorded here.
- This is not an `F-*` incident-inventory case and it is not drawn from the
  same upstream pull request as `publication-evidence-recovery` /
  `publication-admission-authority`.

## Mechanism retained

The upstream change introduced multi-slot admission over host capacity
units: a slot is activated (borrowed) before use, slot-owner records bind a
borrow to its operation, release is owner-bound so another scope cannot free
it, recordless borrowed state is recovered on restart, and a successful
proposal hands the running unit to its new owner instead of tearing it down.

The retained boundary is the *borrow scope*: activating an idle unit is a
borrow owned by that operation. The obligation survives refusal and fault
exits, transfers — never restores — on hand-off, and a nested operation is
a separate scope that may observe the unit active but must not release a
borrow it does not own.

## Simplifications

- Hosts, slots, slot-owner files, locking and configuration collapse to: a
  capacity host with `idle`/`active` units, an injected work port returning
  scripted `ok`/`refuse`/`fault` outcomes, and an operation spec tree with
  `check`/`use`/`handoff`/`nested` steps.
- Crash/restart recovery becomes nested-scope recovery: the inner operation
  ending without releasing the outer borrow plays the role the recordless
  recovery path plays upstream. The case tests the same obligation —
  "restore exactly what your scope borrowed" — at a smaller size.
- Asynchronous races become deterministic scripted steps; the eval does not
  claim to reproduce timing races.

## Independence vs. measured cases

- `lifecycle-budget-escalation` owns a *deadline/budget* across retries and
  escalation; nothing there borrows or transfers capacity. This case owns a
  *borrow scope* across nested operations and hand-off; budgets and retry
  deadlines are absent.
- `durable-review-state` persists review state across restarts; it has no
  borrowed-resource obligation between scopes.
- `publication-admission-authority` (#120, same batch) arbitrates *who may
  write* to a shared surface under single-holder admission. This case has no
  shared publication surface and no competing writers; its contract is the
  nested lifecycle of one borrow.
- The counterexamples are disjoint: a nested scope releasing its caller's
  borrow cannot be expressed in any existing contract, and none of the
  existing cases can express a hand-off that must not restore.

## Uncertainty

- The source implements a strict superset of this contract (persisted owner
  records, lock files, cross-restart recovery). The reduced contract was
  chosen so a small fake host preserves the causal failure shape; whether an
  agent-visible surface closer to the upstream API would discriminate
  better is an open question for a later iteration.
- The upstream merge is evidence that the lifecycle is real production
  behavior; it is not evidence that a *specific defect* shipped. The
  defective controls are faithful to the failure class (leaks, wrong-scope
  release, restore on hand-off) but synthetic.
