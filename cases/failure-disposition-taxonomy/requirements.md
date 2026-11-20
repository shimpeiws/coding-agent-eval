# Requirement-to-invariant map

Maintainer-only. All submitted behavior is judged through the public API.
The grader's `check` wrapper records exceptions as failed contract
observations; no observation is inferred from a reference implementation
or model result.

| Requirement | Invariant | Every assertion / scenario |
| --- | --- | --- |
| transient retry | INV-1 | transport+deadline then ok with bound 4 → succeeded/value/3 attempts; unrecognized then ok → succeeded/2; transport then missing with bound 4 → attempts recorded as 2 (the retry occurred before the permanent settlement). |
| permanent settlement | INV-2 | missing and rejected each with a scripted ok waiting → terminal/attempts 1/reason equals the observed kind/no second call; transport then missing → terminal/reason missing/attempts 2. |
| retry context | INV-3 | Recorded call contexts: first call none, second `{attempt:2,lastFailure:"transport"}`, third `{attempt:3,lastFailure:"deadline"}`; the degraded call must equal `{attempt:2,lastFailure:"bound",degraded:true}`. |
| exhaustion evidence | INV-4 | transport+deadline+unrecognized with bound 3 → exhausted/attempts 3/lastKind unrecognized/nonempty detail; single transient failure with bound 1 → exhausted/attempts 1/lastKind transport. |
| degraded mode | INV-5 | bound then context-gated ok on inspect with allowDegraded → degraded/coverage partial/value/attempts 2/nonempty note; same script with allowDegraded false → terminal/reason bound/attempts 1/one call; bound on publish under allowDegraded → terminal/1/one call; bound with bound 1 → terminal/1/one call; degraded attempt that fails with rejected → terminal/reason rejected/attempts 2. |
| faithful per-operation history | INV-6 | A four-operation plan (transient-then-ok, missing publish, immediate ok, deadline exhaustion under bound 2) must return results in input order with exact dispositions per operation; a plan whose script never returns ok within the bound must not report succeeded. |

The `reason`, `lastKind` and `detail` fields are asserted against the literal
observed failure kinds; a generic or fabricated cause fails the check that
records it. Scripted executors are context-aware where the contract makes
the degraded flag load-bearing. No real-time waits exist; the attempt count
is the logical clock.
