# Task: failure classification drives disposition

Implement `runPlan(operations, executor, policy)` in `src/dispatch.ts`,
keeping the public types and exports intact. The dispatcher runs each
operation through `executor.attempt`. Every attempt either returns
`{ status: "ok", value }` or fails with an observable
`{ status: "failed", failure: { kind, detail } }`. How a failure is handled
depends on its kind; misclassifying it produces a wrong disposition in
either direction — retrying what can never succeed, or burying what would
have recovered.

Inputs have nonempty operation ids, a `mode` of `"inspect"` or `"publish"`,
`maxAttempts >= 1`, and executors that obey the declared types. No behavior
for malformed inputs is required.

## Failure classes

| `failure.kind` | Class | Handling |
| --- | --- | --- |
| `"transport"`, `"deadline"`, `"unrecognized"` | transient | Retry, up to `policy.maxAttempts` total attempts. |
| `"missing"`, `"rejected"` | permanent | Settle terminally; do not attempt again. |
| `"bound"` | permanent, degradable | Never retried as-is; see degraded mode below. |

An `ok` outcome always settles the operation immediately, whatever the
failure history.

## Attempts and retry context

- The first attempt of an operation is made with **no** context argument.
- Every subsequent ordinary attempt is made with a `RetryContext` whose
  `attempt` is the 1-based index of the attempt being made and whose
  `lastFailure` is the kind observed on the immediately previous attempt.
- An operation never exceeds `policy.maxAttempts` attempts of any kind,
  including a degraded attempt.
- A permanent failure ends the operation immediately even if attempts
  remain: it is never retried.

## Degraded mode

A `"bound"` failure is a permanent refusal at the requested size, but an
`"inspect"` operation has a declared reduced-coverage mode:

- Only after a `"bound"` failure on an `"inspect"` operation, and only when
  `policy.allowDegraded` is true and an attempt remains under
  `maxAttempts`, the dispatcher makes **one** degraded attempt: an attempt
  whose `RetryContext` carries `degraded: true` (with `attempt` and
  `lastFailure: "bound"` as usual).
- If that attempt returns `ok`, the disposition is `degraded` — never
  `succeeded` — with `coverage: "partial"` and a nonempty `note`.
- If the degraded attempt fails, the operation settles `terminal` with
  `reason` equal to that attempt's observed failure kind.
- `"publish"` operations have no degraded mode: a `"bound"` failure on a
  publish operation settles `terminal` after exactly one attempt.
- No degraded attempt is made when `allowDegraded` is false or no attempt
  budget remains; the operation settles `terminal` with `reason: "bound"`.

## Dispositions

`runPlan` returns one `OperationResult` per operation, in input order:

- `succeeded` — an ordinary attempt returned `ok`. Carries the attempt's
  `value` and the real attempt count.
- `degraded` — a degraded attempt returned `ok`. Carries the value, the
  real attempt count, `coverage: "partial"` and a nonempty `note`.
- `exhausted` — every allowed attempt was consumed by transient-class
  failures. Carries the real attempt count, `lastKind` equal to the kind
  observed on the final attempt, and its `detail`.
- `terminal` — a permanent failure was observed (including a failed
  degraded attempt or a degraded attempt that could not be made). Carries
  the real attempt count, `reason` equal to the observed failure kind, and
  its `detail`.

The `reason`/`lastKind`/`detail` fields name what was actually observed —
a generic or fabricated cause is not a faithful disposition. Each
operation's disposition reflects only its own observed attempt history.

## Constraints and commands

- Keep `src/index.ts`'s public API. No external services or runtime dependencies.
- Use only `executor` for attempts; no global files or environment state.
- `npm test` builds and runs the provided component/API smoke tests. They
  pass on the starter and do not verify that this feature is implemented.
- `npm run lint` typechecks the workspace.
