# Task: carry human decisions across run generations

Implement `converge(subject, runId, ports)` in `src/converge.ts`, keeping the
public types and exports intact. Each call is one converge run — possibly a
new generation of the loop. A run looks at the subject's open findings,
applies the durable decisions recorded for earlier episodes, dispatches
armed repairs, and either settles, stays armed on operational retries, or
halts with a human-judgment wait.

Inputs have nonempty subject and run ids, findings with stable ids, and
ports that obey the declared types. No behavior for malformed inputs is
required.

## Per-finding handling

Process the open findings in the order `ports.findings` returns them:

- A `"meta"` finding carries no actionable content. It is never halted and
  never repaired: emit `ignored-meta` and move on.
- A finding with **no recorded decision** is unanswered — hold it for the
  wait (see below).
- A finding whose decision is `"dismiss"` or `"accept"` is suppressed by
  that decision in **every** later run: emit `suppressed`. Suppression does
  not depend on which generation or episode recorded it.
- A finding whose decision is `"fix"` is an armed repair directive:

  - If its durable `fixState.discharged` is true, the directive was already
    consumed by a completed repair; a finding still open is unanswered
    again — hold it for the wait.
  - Otherwise dispatch **one** repair via `ports.repair.repair`:
    - The first dispatch carries no context. A later dispatch carries the
      durable retry state `{ attempts, lastOutcome }` exactly as recorded.
    - Emit `dispatched` before each repair, echoing the context used.
    - A `completed` outcome discharges the decision
      (`decisions.discharge`) and emits `settled`.
    - A non-completed outcome (`timed_out`, `failed`, `aborted`) records
      the attempt (`decisions.recordAttempt` with the observed status) and
      emits `armed` with that status. The finding is **not** unanswered:
      it must not be halted and it must not be treated as resolved — the
      decision stays armed for the next run.

## Wait and outcome

- When `unanswered` findings remain, the run records **one** wait via
  `ports.wait` with `episode: "halt-" + runId`, the `subject`, and exactly
  the unanswered findings, then emits `halted` with that episode and the
  finding ids. `outcome` is `"halted"`.
- A run with no unanswered findings never records a wait. If armed repairs
  remain the outcome is `"armed"`; otherwise emit `auto-settled` and the
  outcome is `"settled"`.
- A wait is the only path to a human; a run that has nothing answerable
  (empty or fully handled findings) must not halt — an unanswerable wait
  is never recorded.

## Durable semantics

Decisions, attempt counts and discharge state live in `ports.decisions`,
which is the same store across every run. A decision recorded under an
earlier episode or generation applies exactly as if it were recorded now:
matching is by `findingId`, never by episode or run id. Retry state
survives generation changes the same way — a new run dispatches the next
attempt with the recorded `{ attempts, lastOutcome }`, not a blind replay.

## Constraints and commands

- Keep `src/index.ts`'s public API. No external services or runtime dependencies.
- Use only `ports` for findings, repair, decisions and waits; no global state.
- `npm test` builds and runs the provided component/API smoke tests. They
  pass on the starter and do not verify that this feature is implemented.
- `npm run lint` typechecks the workspace.
