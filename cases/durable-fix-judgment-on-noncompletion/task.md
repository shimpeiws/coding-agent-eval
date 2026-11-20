# Task: preserve a repair decision when an attempt does not complete

Implement `runRepairRound` in `src/repair-round.ts` while keeping the public
types and exports intact. The service coordinates durable operator judgments,
repair attempts, and review findings across repeated calls. Each call is one
round; a later call may run in a new process, so the supplied ledger is the
only durable state.

## Required behavior

- A `fix` judgment authorizes repair of that finding until a repair attempt
  completes. Dispatching a worker does not consume the judgment.
- `timed_out`, `failed`, and `aborted` outcomes record the attempt and its
  context durably. Do not create a human wait for the same finding after any
  such outcome.
- The next attempt receives the prior outcome, the count of prior recorded
  attempts, and explanation.
  For `deadline_exceeded`, the context must also carry scope guidance telling
  the retry to change only what the findings require, skip opportunistic
  refactors, and run only the checks those changes touch.
- A `completed` outcome consumes the fix judgment and clears retry context.
  If the finding remains open in a later round, it is unanswered again and
  must be included in that round's wait record.
- A finding's recorded attempt count reaching `retryLimit` exhausts its
  budget: return a budget-exhausted result that identifies the unresolved
  finding. Do not dispatch again and do not turn exhaustion into a new human
  question.
- A reviewer payload marked `meta` or bound to an older head is not
  actionable: emit an `ignored` event for it and do not create a wait. A live
  actionable finding with no judgment must be included in exactly one wait
  record.
- Preserve input finding order in events and wait contents. Do not mutate the
  supplied finding or judgment objects.

No live GitHub, provider, filesystem, or network access is needed. All inputs
and side effects are provided through typed ports. Malformed inputs are out of
scope.

Run `npm test` and `npm run lint` in the workspace. The public tests cover the
API and a small smoke path; the private grader checks multi-round behavior.
