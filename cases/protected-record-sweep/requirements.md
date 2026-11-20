# Requirement-to-invariant map

Maintainer-only. All submitted behavior is judged through the public API.
The grader's `check` wrapper records exceptions as failed contract
observations; no observation is inferred from a reference implementation
or model result.

| Requirement | Invariant | Every assertion / scenario |
| --- | --- | --- |
| protection is absolute | INV-1 | `quarantined`+`cleanupPending`+`budgetExhausted`, `export-held`+`cleanupPending`, `foreign-live`+`cleanupPending`+`fingerprintStale`+`budgetExhausted` → all `protected`, zero `reclaim` and zero `fault` calls. |
| per-class reclamation | INV-2 | `pending-retry`+`budgetExhausted`, `resolved-wait`+`waitResolved`, `stale-fingerprint`+`fingerprintStale`, `superseded`+`superseded` → each `reclaimed` with the item result and the `reclaim` side effect both naming the literal reason (`budget-exhausted`, `wait-resolved`, `stale-fingerprint`, `superseded`), in input order. |
| unsatisfied records kept | INV-3 | `pending-retry`+`cleanupPending` (budget not exhausted), unresolved `resolved-wait`, `live`, fresh `stale-fingerprint` → all `kept`, zero side effects. |
| precondition gate | INV-4 | `pending-retry`+`budgetExhausted`+`requiresResource` on a missing resource → `deferred`, no reclaim; the same facts with the resource present → `reclaimed` with `budget-exhausted`. |
| fault isolation | INV-5 | `examine` throws for `f1`, with a reclaimable `f2` and a protected `f3` after it → all three item results in order, `f1` `faulted` and the only `fault` call, `f2` `reclaimed`, `f3` `protected`. |
| idempotent pass | INV-6 | `alreadyReclaimed`+`cleanupPending`+`budgetExhausted` → `kept`, no reclaim; an empty/settled inventory produces an empty item list with zero `reclaim`/`fault` calls. |

Item outcomes, `reclaim` call order and reasons, `fault` call targets and
result ordering are asserted literally. An outcome value other than the
declared vocabulary, or a `reclaim` against a protected/unsatisfied/
deferred/already-reclaimed record, fails the check that records it.
`examine` is the only throwing port; every fault is scripted.
