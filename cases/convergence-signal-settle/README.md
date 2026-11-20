# Case — convergence-signal-settle

Mode A evaluation case. Models a bounded post-push convergence gate that
waits for externally materialized signals — check runs, commit statuses,
and reviews — to report success for the change's current head, rather
than treating the absence of signals as success.

## What the task asks

The agent-visible workspace (`workspace/`) ships a deterministic signal
model — observation, feed port, and a scripted feed double — plus the
`converge` entry point, which throws "not implemented". The task
(`task.md`) asks the agent to implement the gate under a stated contract:

- `expect.signals` names the required signals; unconfigured names never
  matter.
- One resolution contract covers all three surfaces: a name resolves on
  the first surface in `check-run`, `commit-status`, `review` order that
  carries it, and within that surface the greatest `seq` decides.
- Only observations attributed to the current head count; a head update
  discards retained observations and restarts the settle window.
- A resolved failure terminates the run; convergence requires the
  all-success resolution to hold unchanged for `settleTicks` quiet polls;
  the budget exhausting produces a distinct `exhausted` outcome that
  names the unresolved signals.

## How grading works

The private grader drives the submission through scripted feeds in a
subprocess driver, one scenario per process, and judges the returned
outcome, head, tick count, and reason against the invariants in
`case.json`. A feed probe independently verifies the scripted-feed double
replays its script faithfully (INV-8). All waits are logical tick counts;
there are no sleeps or wall-clock reads.

The grader's own unit tests replay every scenario in-process against
flag-injected implementations, pinning which defects each invariant is
expected to catch.

## Expected agent-visible failure

The pristine workspace builds and passes its public tests; grading the
unimplemented `converge` fails INV-1 through INV-7 while INV-8 (the feed
contract, which ships complete) passes.

## Files

- `workspace/` — agent-visible TypeScript workspace (public API and
  public tests).
- `task.md` — the task statement and the observable contract.
- `grader/` — private grading code: scenario judges, subprocess driver,
  shared feed runner, grader unit tests.
- `controls/` — reference, alternative, historical defective, and four
  single-defect overlays; see `controls/README.md`.
- `case.json` — mode, status, controls, and invariant declarations.
- `provenance.md` — incident provenance and simplification notes.
