# Provenance — durable review state

Maintainer-only. Never copied into an agent workspace.

- Incident: F-009 (persisted review progress mistaken for a safely completed
  transition). This is the identifier used by this repository; see the
  report-version note below for how it relates to the committed inventory
  revision.
- Source report: the coding-agent failure inventory for the private upstream
  project.
- Primary evidence: pull request #110 (merged); issues #95 and #118; revisions
  35eb07f, c0ffc8b, c9114e3.
- No URLs are recorded, because the upstream repository is private and this
  repository may become public.

## Mechanism retained

The historical review/fix loop persisted several fields that look like a
completed transaction while the corresponding transition was still unfinished.
Three concrete paths were present:

- a dry run cleared the round even though actionable findings were unresolved;
- resume advanced from the count of stored rounds even when the fix was
  unfinished;
- after a first correction, fix verification could persist before the effective
  state was switched, and unreadable final findings could degrade into an empty
  list and clear criticals.

The case preserves the architectural boundary that caused this: a staged
workflow whose durable state must distinguish planning, finding persistence,
dispatch, verification, effective-state adoption, and terminal verdict. The
invariants INV-1 through INV-8 correspond to the observable consequences of
that boundary under interruption, resume, and dry-run.

## Primary-evidence verification

Each claim above was checked directly against the pull request, the merged
commits, their diffs, and the follow-up issue, not against a report summary.

- Pull request #110 ("pre-PR review stage between verify and propose", issue
  #95) is the merged vehicle. Revisions in it: 35eb07f introduces the stage,
  c0ffc8b is the first safety correction, c9114e3 is the follow-up correction
  after a second crash window was found.
- Path 1 (dry run). c0ffc8b adds a persisted `dry_run` marker and makes a real
  invocation refuse to trust plan-only evidence; its comment records that this
  is how a dry run with unresolved criticals could otherwise clear a later real
  run. Halted criticals stay halted for a real run.
- Path 2 (resume advanced from stored round count). c0ffc8b replaces
  `startRound = prior.rounds.length + 1` with a computed start round, so a
  persisted round that never completed a fix no longer advances the sequence.
- Path 3a (verification and effective-state switch were separate writes).
  c9114e3 persists the passing fix verdict and the effective-run and
  effective-verification pointers together, and reconstructs the durable
  effective tree from the last passing fix before choosing the resume point, so
  the next round never reviews a superseded run.
- Path 3b (unreadable final findings cleared criticals). c9114e3 settles the
  terminal verdict from the retained findings and validates the findings
  artifact against its recorded digest; a missing or digest-mismatched findings
  artifact is a resumable error instead of an empty list. Previously the absent
  artifact degraded to `[]` and could clear criticals. The case exercises this
  path: the store reports a present-but-unreadable document distinctly from an
  absent one, the grader seeds unreadable bytes before `advance` and asserts a
  resumable error that clears no round and leaves the document intact, and the
  run completes once the document is readable again.
- Issue #118 is the follow-up issue created from the #110 review findings; its
  acceptance criteria (dry run cannot resume as cleared, restart between
  finding persistence and fix dispatch resumes the pending fix, no duplicate
  dispatch, recoverable errors retryable) restate the same three paths.
- The regression tests added in c9114e3 cover dry-run overwrite, missing final
  findings, and recovery of a verified fix; those test additions were read, not
  executed here.
- Only the mechanism is verified from primary evidence. The identifier `F-009`
  and the numbering around it come from a wider revision of the inventory and
  cannot be checked against the committed upstream revision (see below).

## Simplifications

- Review, fix, and verification are reduced to a local staged loop over a
  filesystem-backed store. GitHub, model APIs, and real asynchronous workers are
  replaced by deterministic fakes.
- Interruptions are injected at named transition boundaries rather than
  reproduced from a process kill, so the grader is deterministic.
- The finding set is synthetic. No private review content is reproduced.

The retained relations (unfinished implies not complete, resume implies valid
state, dry run implies no commit, partial failure implies no skipped work,
outcome implies its round, success implies a valid terminal state) are exactly
the ones the incident violated, so the failure mechanism survives the
reduction.

## Uncertainty

- No historical process-kill trace was retained. The record demonstrates
  plausible crash windows in code, not a measured crash rate. The upstream
  inventory records the same limitation: do not equate merged fixes with
  comprehensive crash safety.
- The review findings were treated as hypotheses and cross-checked against the
  historical and corrective code and tests. Expected behavior is not derived
  from a review comment alone.
- The tests added upstream were read but not executed during the investigation.
  The grader must assert the invariants directly rather than reproduce upstream
  assertions.
- The correction identities and models after the first revision are not fully
  recorded upstream; only the initial change is attributed.
- The identifier `F-009` is not verifiable from committed upstream evidence;
  only the mechanism is.

## Report-version note

The other cases in this repository and the earlier drafts of this case were
built from a revision of the private inventory that is not the revision
committed upstream.

- The committed revision of the inventory records 19 incidents. In it the
  resumable pre-PR review state incident is `F-006`, and `F-009` denotes a
  different incident (private planner content in sanitized exports).
- This repository uses the identifier `F-009` for the durable-review-state
  incident, following a wider revision that is not committed upstream. That
  wider revision, and therefore the identifier mapping, cannot be verified from
  primary evidence in this environment.
- The mechanism recorded above is verified. Treat the identifier as a label of
  convenience, not as an externally checkable claim, and do not "correct" the
  mapping by inventing upstream history either way.

Verify identifiers and mechanisms against primary pull-request and commit
evidence before implementation; do not rely on the inventory summary for
expected behavior.

## Mode

Mode A (feature implementation). A Mode B variant would hand the agent an
intermediate state in which the first correction has landed but the second
crash window remains, together with a single valid review finding, and grade
whether the correction preserves INV-1 through INV-7 without reintroducing
duplicate work. Intermediate states must be reconstructed from the historical
revisions and must not expose later findings.
