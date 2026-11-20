# Task: lifecycle-owned budgets across escalation

Implement `runLifecycle(policy, clock, executor)` in `src/lifecycle.ts` while
keeping the public API. One invocation owns one lifecycle, its absolute time
budget, attempt count and monetary receipt ledger. All work is synchronous and
deterministic. The injected executor advances the injected monotonic clock;
your lifecycle code only reads that clock. Do not use wall-clock time or sleep.

## Valid inputs and executor behavior

- `lifecycleMs` and `budgetUnits` are nonnegative integers. `attemptMs` is a
  positive integer. `maxAttempts` is an integer from 0 through 100.
- `tiers` is nonempty, with distinct nonempty names and nonnegative integer
  `reserveUnits`. All timestamps, durations and sums fit safe integers.
- `clock.now()` is an absolute monotonic timestamp in milliseconds; it may
  start above zero. Both callbacks cooperate with the supplied deadline:
  they never advance beyond it, but may finish **exactly** at it.
- `prepare(context)` returns `ready`, `retryable` or `fatal`. It cannot
  dispatch work and supplies no monetary receipt. `run(context)` is the only
  dispatch boundary and returns `success`, `retryable`, `fatal` or `timeout`
  plus explicit receipts. Expected failures use those return values, not
  exceptions. Behavior for invalid inputs or thrown callbacks is not required.
- Receipt ids are nonempty and scoped to this lifecycle. Units are nonnegative
  integers, including zero. Repeated ids always have identical units. The
  total of **new unique** receipt units in one dispatch is at most that tier's
  reservation. Old receipts may be replayed within and across dispatches.
  There are no unreported asynchronous bills or unsettled external work after
  a callback returns. A later lifecycle has its own receipt namespace.

## Observable requirements

1. Capture the lifecycle start once. Its absolute deadline is
   `start + lifecycleMs`; retries, preparation and escalation never renew it.
   Preparation and dispatch both consume whatever time the clock actually
   advances. Never prepare after lifecycle expiry, and never dispatch at or
   after an applicable deadline. A result arriving **at** a deadline is late.
2. Each admitted attempt starts immediately before preparation. Its deadline
   is `min(lifecycle deadline, attempt start + attemptMs)`. Pass the same
   absolute deadline to both preparation and dispatch. Each admitted attempt
   calls preparation once and dispatch at most once, after a timely `ready`.
   Preparation does not grant a fresh timeout for dispatch. If preparation reaches the deadline,
   skip dispatch and proceed to the next admission check.
3. Before preparation, select the tier for this attempt and require its
   `reserveUnits <= budgetUnits - spentUnits`. Otherwise stop for cost, without
   consuming an attempt or calling either callback. A reservation is an
   admission bound, **not an expense**. Unused reservation is immediately
   available to a later attempt; actual spend and remaining budget persist
   across all retries. Do not skip an unaffordable tier to try another one.
4. Charge only the explicit receipts returned by `run`, once per id in the
   lifecycle. A dispatched operation can be free. Record even a zero-unit
   receipt, and preserve first-observed order. Charge receipts before handling
   dispatch outcome or expiry: timed-out and fatal dispatches can still have
   incurred billable work. Never infer a charge from dispatch, an attempt, a
   reservation or its outcome. Duplicate receipts are notifications of the
   same work, not new expenses.
5. Every admitted preparation consumes one attempt, even if preparation fails
   or consumes the deadline. A retryable pre-dispatch failure retries under the
   shared remaining budgets. A fatal preparation stops unless already late.
   Neither failure charges money. Its elapsed preparation time still counts.
6. Attempt numbering starts at 1. Attempt `n` uses
   `tiers[min(n - 1, tiers.length - 1)]`: each retry advances one tier, then
   reuses the last tier. This also applies after pre-dispatch failures and
   attempt expiry. At each admission boundary check **in order**:
   lifecycle expiry (`time-budget`), attempt limit (`attempt-limit`), then
   selected-tier affordability (`cost-budget`). After preparation or dispatch,
   reaching the attempt deadline takes precedence over `fatal`/`success` and
   returns to admission checks. A timely dispatch `success` ends the lifecycle
   immediately, even if it spent the exact monetary budget; timely `fatal`
   stops immediately. Dispatch `retryable` or `timeout` retries. Zero lifecycle
   time or zero attempts can stop without callbacks. A zero monetary budget
   still permits a zero-reservation tier.
7. Return the public `LifecycleReport`: `status` is `succeeded` only for reason
   `success`, otherwise `stopped`; `attempts` counts admitted preparations,
   `elapsedMs` is current clock minus original start, `spentUnits` is the sum
   of unique charged receipts, and `chargedReceipts` contains one `{id, units}`
   per id in first-observed order. Do not mutate caller policy or receipts.
   Independent invocations must not share budgets, attempt counters, clocks or
   receipt ledgers. Additional report fields are allowed; required fields must
   satisfy this contract.

## Example: preparation failure is time, not money

With a 20 ms lifecycle, 6 ms attempts, two tiers reserving 5 units each, a
5-unit budget and at most two attempts: preparation may fail retryably after
2 ms. It consumed attempt 1 and 2 ms but no money. Attempt 2 starts at 2 ms,
has absolute deadline 8 ms, and may prepare for 1 ms then succeed in 1 ms
with a 2-unit receipt. Report success, 2 attempts, 4 ms elapsed and 2 units
spent. Charging the first reservation would incorrectly prevent that retry.

## Constraints and commands

Use only the injected clock/executor for time and work. No external services,
runtime dependencies, filesystem or global state. `npm test` builds and runs
the provided clock/API component tests; these pass on the throwing starter and
do not verify lifecycle correctness. `npm run lint` typechecks the workspace.
