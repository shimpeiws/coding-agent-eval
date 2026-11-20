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

The `advance` entry point commits each round transition to `state.json` and
resumes from the last readable durable state. A caller supplies the store, the
review/fix/verify steps, and an optional interruption hook, so a run can be
made deterministic and interrupted at named transition boundaries. An
unreadable state document produces a retryable result without changing the
document or running any steps. A dry run computes the result without saving.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
