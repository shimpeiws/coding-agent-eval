# Task: disposition findings from delivery-bound evidence

You are working in a TypeScript model of post-repair finding
reconciliation. A review pass leaves *findings* — claims bound to sites
in a synthetic program, each with required verification *checks*. When a
repair run completes and delivers a change, `reconcile` decides a
disposition for every finding from real verification evidence and
persists it, bound to the delivery's head.

`src/model.ts` holds the site, program, check, finding, delivery, probe,
evidence, disposition, and result types, plus the pure helpers
(`siteKey`, `sameSite`, `siteIn`, `evaluatePredicate`, `evidenceId`).
`src/ports.ts` holds the `VerificationPort` the reconciliation trusts, a
`LocalVerification` implementation that really evaluates probes against
program snapshots, the append-only `DispositionLedger` port, and an
in-memory store. `src/reconcile.ts` holds the entry point, which
currently throws.

Implement `reconcile` in `src/reconcile.ts`:

```ts
reconcile(
  priorFindings: readonly Finding[],
  deliveredChange: DeliveredChange,
  evidence: VerificationPort,
  ledger: DispositionLedger,
): ReconcileResult
```

## The evidence model

Evidence comes only from the injected verification port. For every
required check at every claim site of a finding, probe each site in the
claim site's *scope*: the claim site itself, plus every site the
delivery's `siteCorrespondence` binds to it (`from` is the claim site,
`to` is where the fix may live — a helper the claim site delegates to).
The delivery's `changedSites` is the attested set of sites the change
touched.

A returned `EvidenceRecord` is evidence *for its own binding*, not for
the request that produced it:

- A record counts only when its `findingId`, `checkId`, `site`, `head`,
  and `commit` all match the request exactly. A record bound to a
  different finding, check, or site is not evidence for that request.
- A record bound to a `head` or `commit` other than the delivery's is
  **stale**: it is persisted as a `stale` disposition record bound to
  *its own* head and commit (one record per
  (`findingId`, `head`, `commit`)), and it never contributes a verdict
  to the current delivery.
- `verdict: "unknown"` is usable evidence that proves nothing.

The worker's `declaredFixed` list is informational only. It is never
evidence and never decides a disposition.

## Required-check semantics

For one required check at one claim site:

- **satisfied** — some in-scope site returned a `satisfied` record bound
  to the current head and commit, and that site is in `changedSites`.
  Satisfied evidence anywhere in scope satisfies the check.
- **contradicted** — no satisfied record in scope, and some in-scope
  site returned a `violated` record bound to the current head and
  commit.
- **unproven** — anything else: missing evidence (`null`), `unknown`
  verdicts, or records that fail the binding rules above.

## Dispositions

Every input finding produces exactly one `DispositionRecord` in the
result, in input order, bound to the delivery's head and commit:

- `fixed` — every required check is satisfied at every claim site.
- `regressed` — the finding is not fixed, the ledger already holds a
  `fixed` record for it, and at least one required check is contradicted
  at the current head. The new record supersedes the finding's earlier
  fixed disposition.
- `kept_open` — anything else. The record carries a `reason`:
  `"check-violated"` when some required check is contradicted, else
  `"stale-evidence"` when the finding produced no usable current-head
  evidence at all but stale-bound evidence exists, else
  `"insufficient-evidence"`. It also carries `retryContext.outstanding`:
  the (checkId, claim site) pairs that were not satisfied.

Every result records the finding id, the delivery's head and commit, and
the ids of the evidence records the disposition relied on.

## Persistence

- Persisted records are keyed by (`findingId`, `head`, `commit`); at
  most one record exists per key. When a record already exists for a
  finding at the delivered head and commit, reconcile replays that
  record as the finding's result — it does not append another.
- An interrupted run leaves whatever records already appended; a later
  run replays those and completes the rest, converging to the same
  single record per key.
- Records are append-only: a `regressed` disposition at a new head is a
  new record; it does not rewrite older history.

## Input validity and edge cases

- Duplicate finding ids are invalid input: throw.
- An empty `head` or `commit` on the delivery is invalid input: throw.
- An empty findings list yields empty `results` — no probing, no writes.
- A finding with no claim sites or no required checks cannot be proven:
  it stays `kept_open` with `"insufficient-evidence"`.
- Failures from the verification port or the ledger propagate. A failing
  dependency is never treated as a clean run.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
