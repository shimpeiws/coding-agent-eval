# Case — admission-capacity-lifecycle

Mode A reconstruction of the borrowed-capacity lifecycle in stock B PR #98 —
selected as the reserve sourcing target in the #118 / PR #119 corpus study and
implemented for #121. An operation that activates an idle capacity unit owns
the obligation to restore it; nested scopes must not release the caller's
borrow, a hand-off transfers the obligation instead of restoring, and failure
exits still restore.

## Status

`draft`: implemented and deterministic-validated, pending the separate
independent readiness review. The source mechanism was re-read from the
merged change history; the public contract is the reduced form recorded in
`provenance.md`, not a claim about upstream policy. Frontier trials and
admission decisions are a later frozen-protocol step under #84/#85.

## Components and controls

The public workspace has a throwing `runOperation` entry point, port types
and a `MemoryHost` for agent tests. The private grader drives literal
operation specs — nested scopes, refuse/fault scripts, hand-offs — against a
recording host and work fake, and compares the ordered host/work call trace
(including the unit state visible at each work call), the per-scope report
and the final unit states against hand-worked expectations. It never imports
a solution.

The reference borrows lazily and restores in `finally`; the alternative runs
an explicit cursor loop settling through a lease record. The combined defect
keeps a process-wide borrow ledger released by whichever scope exits first,
skips restore on aborts and deactivates at hand-off. Seven single-mechanism
controls exercise lost restore on fault, nested scope releasing the caller's
borrow, restore-before-use, hand-off restoring, unconditional release, use
without activation and blanket refusal. See `controls/README.md`.

## Validation

After root `npm ci` under Node 24:

```sh
npm run lint
npm run build
node --test dist/scripts/lib/admission-capacity-lifecycle.test.js
npm run check:isolation -- admission-capacity-lifecycle
```

The regression grades every control directly, including public build/import
tests so syntax errors cannot count as defect detection, and checks the
starter's judged failure plus clean reference replay. Recorded outcomes are
in `validation.md`. Private material never enters an agent workspace.
