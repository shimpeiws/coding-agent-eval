# Finding ledger across heads

A small TypeScript model of a review-finding ledger. A review pass reports
findings anchored to file lines; the ledger tracks each finding as a
*concern* and reconciles the tracking state every time the reviewed head
changes — moving anchors to their new lines, retiring the ones it can no
longer locate, and posting, resolving, or marking outdated the comments it
owns.

## Modules

- `src/ledger.ts` — head snapshots, anchors, concerns, the deterministic
  concern identity and comment marker, the comparison result type, a
  content-based line alignment, and a local comparison implementation.
- `src/reconcile.ts` — the reconciliation entry point, the comparison and
  review step ports, and the comment port through which the ledger acts on
  the comments it owns.

The reconciliation entry point `reconcile` is not implemented yet; it
throws. A caller supplies the ledger, the comparison/review steps, the
comment port, and the authenticated author the ledger acts as, so a run can
be made deterministic and the comparison can be made to fail explicitly.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
