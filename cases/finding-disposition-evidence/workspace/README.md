# Finding disposition evidence

A small TypeScript model of post-repair finding reconciliation. A review
pass leaves findings — claims bound to sites in a program, each with
required verification checks. When a repair run completes and delivers a
change, `reconcile` decides a disposition for every finding from real
verification evidence and persists it bound to the delivery's head.

## Modules

- `src/model.ts` — sites, the synthetic program model (guards, early
  returns, calls), check predicates and their evaluation, findings,
  deliveries, probe requests, evidence records, dispositions, and the
  deterministic evidence id.
- `src/ports.ts` — the injected `VerificationPort` the reconciliation
  trusts, a `LocalVerification` implementation that really evaluates
  probes against program snapshots, the append-only `DispositionLedger`
  port, and an in-memory store.
- `src/reconcile.ts` — the reconciliation entry point, which currently
  throws.

A caller supplies the findings, the delivered change, the verification
port, and the ledger, so a run can be made deterministic and evidence
failures — missing, unknown, or stale-bound records — can be injected
explicitly.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
