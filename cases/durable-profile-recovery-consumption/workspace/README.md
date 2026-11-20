# Durable profile recovery consumption

A small TypeScript model of a capacity-gated work dispatcher. Work
items may carry a durable, approved recovery intent bound to one
profile identity. `dispatch` decides, per item, whether a worker
launches — and an approval is consumed only by a launch that actually
happens.

## Modules

- `src/model.ts` — the recovery intent, work item, outcome and report
  types, and the refusal-reason vocabulary.
- `src/ports.ts` — the injected `IntentLedger`, `CapacityGate` and
  `WorkerLauncher` ports, plus `InMemoryIntentLedger`,
  `StaticCapacity` and `ScriptedLauncher` implementations.
- `src/dispatch.ts` — the `dispatch` entry point, which currently
  throws.

Callers supply the work list and the ports, so capacity deferral,
launch failure, restart, and unapproved or changed targets can be
exercised deterministically.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with
`node --test`.
