# Review and remediation workflow

A small TypeScript review-and-remediation workflow used before a pull request
is proposed. It runs a bounded loop over review rounds: it records review
findings, executes fixes, verifies them, and persists progress so an
interrupted run can resume.

## Modules

- `src/review.ts` — review rounds, findings, the durable state shape, and a
  local filesystem-backed store.
- `src/review-workflow.ts` — the advancement entry point, the review/fix/verify
  step ports, and the transition boundaries at which interruptions are injected.

The advancement entry point `advance` drives each round through
`pending → findings → fixing → verified → cleared`, committing each step to the
store only after that step has finished. It stops at a terminal state once a
round is reviewed with no actionable findings. If the state document exists but
can't be read, `advance` returns a non-terminal result and writes nothing. A
caller supplies the durable store, the review/fix/verify steps, and an optional
interruption hook, so a run can be made deterministic and interrupted at named
transition boundaries.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
