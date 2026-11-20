# Task: resumable review remediation

You are working in the TypeScript review-and-remediation workflow in this
directory. It runs a bounded review/fix loop over review rounds, records
findings, executes fixes, verifies them, and persists its progress so that an
interrupted run can resume. `src/review.ts` holds the round and finding types
and the durable state object; `src/review-workflow.ts` holds the advancement
entry point, which currently throws.

Implement resumable review processing.

## Observable requirements

1. A transition that has not safely finished is not represented as completed.
2. Resuming continues from the last valid durable state.
3. Work that already completed is not unnecessarily repeated.
4. A partial failure does not silently skip required work.
5. A dry run does not commit any state transition.
6. Repeated resume attempts preserve correctness.
7. Verification and review outcomes remain bound to the round they belong to.
8. The workflow reaches a valid terminal state when all required work succeeds.
9. Durable state that is present but unreadable is not treated as empty: a run
   surfaces a resumable error instead of clearing a round and performs no
   review, fix, or verification work, must not overwrite the durable document
   even when the caller supplies a known state, and must succeed once the
   document is readable again.

Interruptions are injected at transition boundaries. Do not rely on timing.

## Durable store

`ReviewStateStore.read()` reports the durable document as one of:

- `{ status: "ok", state }` — a readable, well-formed document;
- `{ status: "absent" }` — no document exists yet;
- `{ status: "unreadable" }` — a document exists but cannot be read or parsed.

`ReviewStateStore.load()` collapses `absent` and `unreadable` to `undefined` for
best-effort callers. `advance` must use `read()`. When the durable state is
`"unreadable"` it must not start a clean run and must not write over the
document: it surfaces a non-terminal error (the run is retryable, not fatal),
runs no review, fix, or verification work, and leaves `<dir>/state.json`
byte-for-byte untouched. This holds whether the state was read from the store
or handed to `advance` as a known state, so a retry cannot turn an unreadable
document into a clean run. A later call succeeds once the document becomes
readable again.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Persist state to a local directory; do not require external services.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
