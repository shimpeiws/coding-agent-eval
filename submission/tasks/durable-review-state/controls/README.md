# Controls

- `reference/` is the positive control: a correct implementation that passes
  every invariant in `case.json`.
- `defective/` is the negative control: the historical defect. It must fail for
  the expected invariant.
- `alternative/` is an independent correct implementation used to confirm grader
  independence. It is declared in `case.json` and run by `npm run controls`.
- `defective-unresolved-findings/` is a synthetic, post-trial single-defect
  control for #77. It differs from `alternative/` only by omitting
  `resolved: true` when adopting verified findings. It must fail exactly
  INV-5 and INV-8 while the other six invariants pass.

Each directory is an overlay copied over a fresh copy of `workspace/` before
grading. `npm run controls -- durable-review-state` runs all four declared
controls. The root test suite also grades the reference, alternative and
unresolved-findings control and asserts the exact invariant signature. The
INV-5 failure in this single-defect control comes from the real run after the
dry run, not a write during the dry run. The grader selects the first failed
observation, and the test checks that diagnostic as well as the INV-8 terminal
state with unresolved findings.

Run just this diagnostic after `npm ci`:

```sh
npm run build
node --test dist/scripts/lib/durable-review-controls.test.js
```

This synthetic control is not a frozen agent submission or an additional trial.
It checks the proposed failure mechanism without changing the task, starter,
or historical grader. See the comparison report for frozen-evidence access
limits.

The negative control advances a round to `"verified"` before the fix has been
verified, commits transitions during a dry run, and ignores the store's
unreadable signal so an unreadable durable document is treated as an empty,
clean run, so an interrupted, dry-run, or unreadable state is represented as
complete (INV-1 and INV-5).

Fault injection must be explicit and deterministic. Do not use timing races or
arbitrary sleeps. The unreadable-state path (incident path 3b) is fault-injected
by seeding `state.json` with unreadable bytes before `advance` runs; the grader
unit tests also inject the defect with explicit `ignoreUnreadable`,
`neverReportsUnreadable`, `workOnUnreadable`, `trustProvidedState`, and
`restartOnReadable` flags. The workflow must refuse an unreadable document
whether it loads the state from the store or is handed one, so a retry cannot
overwrite unreadable bytes, and must resume a repaired in-progress round rather
than restart it.
