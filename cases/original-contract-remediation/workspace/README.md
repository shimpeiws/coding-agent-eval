# Contract-preserving repair loop

A small TypeScript model of an iterative repair loop. A reviewer raises
findings against a change, a repair produces a change manifest, and the loop
decides whether the cumulative change still satisfies the original contract
before adopting the repair.

## Modules

- `src/contract.ts` — the contract, findings, change manifests, the
  review/repair/check step ports, and `applyManifest`.
- `src/remediate.ts` — the `remediate` entry point, the per-round verdict
  record, and the run outcomes.

The entry point `remediate` is not implemented yet; it throws. A caller
supplies the contract and the review/repair/check steps, so a run can be
made deterministic and every step's inputs can be observed.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
