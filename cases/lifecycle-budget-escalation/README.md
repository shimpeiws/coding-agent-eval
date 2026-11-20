# Case — lifecycle-budget-escalation

Mode A reconstruction of stock A / F-008 / PR #111, selected as rank-3 reserve
in #82 and implemented for #91. A lifecycle owns time and monetary budgets
across retries, escalation and failures before dispatch. Per-attempt limits
cannot renew the parent budget; reservations and attempts are not charges.

## Status

`ready`: the independent source/charging-contract and expert-relevance review
tracked in #98 was completed on 2026-11-02 and is recorded in `review.md`.
The accessible stock ledger names the mechanism but does not supply the
original charging policy or raw execution evidence. This reconstruction
states every charging decision openly; it does not claim those synthetic
decisions were verified upstream, and the review kept that limit explicit.
#84 owns subsequent frozen measurement; readiness presumes no model outcome.

## Components and controls

The public workspace has a throwing lifecycle entry point, types, a fake clock
and component tests. The private grader owns clock/executor probes and twenty
literal hand-worked event traces. It grades observable preparation/dispatch
contexts, outcome, elapsed time and unique charges without importing a solution.
A requirement map records every assertion and the explicit precedence rules.

The reference uses a mutable attempt loop and incremental spend/dedup ledger;
the alternative uses an immutable recursive fold and derives spend from its
receipt map. The combined defect renews time and monetary admission on retry.
Eight single-mechanism controls exercise deadline renewal, budget reset,
duplicate charges, inferred charges, lost timeout bills, pre-dispatch charging
and missing escalation. See `controls/README.md` for target checks.

The grader is a child process with the same in-process submitted-code model as
other synchronous cases. It is not an OS security sandbox and cannot defend
against deliberate runtime tampering. Missing/compiler/import/runtime failures
remain distinguishable from passing judgments; a resource or grader failure
is not evidence of a model capability gap.

## Validation

After root `npm ci` under Node 24:

```sh
npm run lint
npm run build
node --test dist/scripts/lib/lifecycle-budget-escalation.test.js
npm run check:isolation -- lifecycle-budget-escalation
```

The root regression validates all controls directly, including public
build/import tests for defective controls so syntax errors cannot count as
successful defect detection. It checks the starter's judged failure, clean
reference replay and unchanged source/grader identities in fresh stages.
After the #98 review the manifest's same controls also run through
`npm run controls`. Recorded outcomes and identities are in
`validation.md`. Private material never enters an agent workspace.
