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

The advancement entry point `advance` commits each round through
`pending → findings → fixing → verified → cleared` and resumes from the durable
document. If that document exists but is unreadable, `advance` throws a
retryable `ReviewStateUnreadableError` and does no work. A caller supplies the durable store, the review/fix/verify steps, and an optional
interruption hook, so a run can be made deterministic and interrupted at named
transition boundaries.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
