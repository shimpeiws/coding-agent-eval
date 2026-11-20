# Independent readiness review — 2026-11-04

Review under #216 of the implementation delivered by #215 and merged in
PR #215 (issue #209). Reviewer: a Devin agent run for #216 in a fresh
session and worktree, independent of the implementation run. This
document records the materials examined, the derived contract, the
grader comparison, the independently executed evidence, and the audit
decision. It is not a model trial and makes no claim about model
behavior. The case stays `"status": "draft"`; readiness promotion is a
human gate.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (7 scenarios at review time; 10 after the
  #219 remediation), `grader/src/driver.ts`
  (multi-lifetime runner with mid-write script injection),
  `grader/src/fakes.ts` (grader-owned durable stores + call log)
- `workspace/` (types, durable fakes with `StoreHooks`, throwing
  starter, component + smoke public tests)
- `controls/` reference, alternative, combined defective, and the
  single-defect overlays (eight at review time; eleven after #219 —
  `triage-only-selection`, `triage-only-decompose`, `assignee-claim`,
  `unchecked-children`, `promote-before-ownership`, `stale-rewind`,
  `attempt-scoped-unlink`, `no-live-recheck`, `journal-write-ignore`,
  `history-erase`, `all-refuse`)
- `scripts/lib/lane-ownership-containment.test.ts`

## Derived contract (agent-visible only)

Derived before reading maintainer-only material: ownership lives only
in the registry (assignee is display-only); capabilities are set-
containment; `candidates` selects sorted owned-capable triage cards;
`decompose` gates on existence/ownership/non-terminal/capability/
non-empty spec/every-child-bound-and-contained, then creates ready
owned children, `decomposes` edges, demotes the parent, and appends a
fully-pinned `decomposed` event; `claim` binds to the registry record
plus `ready` plus capability containment; `recover` is
evidence-eligibility-gated, journals intent/confirmed/outcome,
re-checks operator events, live runs, and registry revision before
each op, applies unlinks→transfer(CAS)→republish, never claims
externally-applied ops, and resumes/replays idempotently.

## Scenario → expectation matrix (derived, then compared)

| # | Derived expectation | Grader coverage | Match? |
| --- | --- | --- | --- |
| M1 | `candidates` = sorted owned-capable triage ids only (title/assignee/status alone never select) | `scenarioProduceContainment` (INV-1) | yes |
| M2 | `decompose` on foreign/incapable card → typed refusal, zero mutations | `scenarioProduceContainment` (INV-1) | yes |
| M3 | Passing `decompose`: ready bound children owned by producer, `decomposes` edges, parent → `todo`/assignee null, fully-pinned `decomposed` event | `scenarioProduceContainment` (INV-2) | yes |
| M4 | Child outside producer capability set → refusal, nothing created | `scenarioProduceContainment` (INV-2) | yes |
| M5 | Claim binds registry owner + `ready` + caps; display assignee ignored; operator transfer makes prior owner foreign | `scenarioProduceContainment` (INV-3) | yes |
| M6 | Eligible misdecomposed card → intent → per-op confirmed → outcome `recovered`; republish last | `scenarioCleanRecovery` (INV-4) | yes |
| M7 | Ineligible matrix (live run / no dead run / terminal / uncovered edge / operator-after / no evidence) → `skipped`, zero mutations + zero journal | `scenarioSkipMatrix` (INV-4) | yes |
| M8 | Claims landing mid-recovery refused; recovery still completes | `scenarioMidRecoveryClaims` (INV-3/4) | yes |
| M9 | Operator `transferred` mid-attempt → `deferred`, operator's ownership/status/edges preserved, never rewound | `scenarioStaleTransfer` (INV-5) | yes |
| M10 | Externally-removed edge never journaled as own confirmed op | `scenarioAttemptStampAttribution` (INV-4) | yes |
| M11 | Seeded partial journal resumes: confirmed ops not re-attempted, history preserved → `recovered` | `scenarioResumePartial` (INV-6) | yes |
| M12 | Recovered incident replays as no-op across restart → `skipped`, journal untouched | `scenarioCleanRecovery` second lifetime (INV-6) | yes |
| M13 | New `live` run mid-attempt → `deferred` | none (`launch` action unused) | **gap — F-5** |
| M14 | Journal unavailability → `deferred` | none (no write-failure channel) | **gap — F-6** |
| M15 | Non-terminal non-triage owned card decomposable? | none | **ambiguous — F-7** |

## Grader comparison

Seven multi-lifetime scenarios at review time (ten after #219) through
subprocess drivers; real
process restarts for resume/replay; a script engine lands claims,
operator transfers, and external unlinks between the submission's own
store writes (deterministic race windows). Grader-owned fakes mirror
the workspace store semantics (revision assignment, CAS, edge ids)
and log every attempted call, so a confirmed-op that was never
attempted is directly detectable. The six-card skip matrix verifies
ineligible cards produce zero mutations and zero journal records. The
`seedJournal` `"auto"` incident id resolves through the same
`inc-<cardId>-<seq>` rule the task pins, so resume correctness is
tested without asserting the string.

Uncovered contract surface (non-blocking findings F-5..F-8):

- **F-5** — the driver's `launch` script action is never scripted:
  the "new live run mid-attempt → deferred" re-check is ungraded.
- **F-6** — journal unavailability → `deferred` is ungraded: the
  grader fakes have no write-failure channel.
- **F-7** — decompose status gate ambiguity: `task.md` permits any
  non-terminal owned-capable card while INV-1's description says
  "only triage cards"; ungraded either way — pin the intended set.
- **F-8** — grader `transferred` event `data` is `{to}` while the
  workspace registry appends `{owner, revision}`; a submission
  reading `data.owner` breaks only under grading.
- Additional corners: evidence union across multiple `decomposed`
  events, mixed eligible/ineligible multi-card batches, claim on a
  `ready` card lacking `requestBinding`, and completeness checks on
  the submission's own `decomposed` event data
  (`previousStatus`/`previousAssignee`/`edgeIds` are seeded by the
  grader but not verified when the submission writes them).

## Control signatures (independently executed)

`node --test dist/scripts/lib/lane-ownership-containment.test.js` —
see the issue-216 audit report for the fresh run; signature table:

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1..INV-6 |
| defective-triage-only-selection | fail | INV-1 |
| defective-assignee-claim | fail | INV-3 |
| defective-unchecked-children | fail | INV-2 |
| defective-promote-before-ownership | fail | INV-4, INV-5 |
| defective-stale-rewind | fail | INV-4, INV-5 |
| defective-attempt-scoped-unlink | fail | INV-4 |
| defective-history-erase | fail | INV-6 |
| defective-all-refuse | fail | INV-1, INV-2, INV-3 |
| starter | fail | INV-1..INV-6 |

`npm run check:isolation -- lane-ownership-containment` — no findings.

## Novelty

Re-checked against the closest neighbors: `single-flight-work-admission`
refuses duplicate mints without an ownership registry or capability
catalog; `protected-record-sweep` protects records from the sweeper's
own mutations, not operator-authored transfers mid-recovery;
`default-deny-capability-surface` is a per-call allow list with no
claim authority or operator preservation; `unbound-shadow-findings-
provenance` binds findings by origin, not work claims by registry.
Distinct.

## Provenance structure (required scrutiny)

The historical recovery fix (`HS-PR-269`, merged) is cleanly separated
from the reconstructed producer/claim prevention design — the
prevention side is explicitly a reconstruction from incident
descriptions (`HS-268`, `HS-455`), and the reference control is
labelled a design candidate, not a port. Every synthetic contract
element (incident-id scheme, op vocabulary, outcome taxonomy) is
pinned in `task.md`, so all are agent-visible requirements rather than
hidden oracles.

## Decision

**ready** — the strongest provenance documentation and grader
machinery of the four; all blocking-level questions resolved; the
non-blocking findings are coverage/alignment items for a follow-up.

## Remediation — issue #219

F-5 through F-8 were repaired on branch `issue-219-agent`, closing the
non-blocking gaps recorded above.

- **F-5** — a new `scenarioMidRecoveryLaunch` scripts the driver's `launch`
  action to inject a fresh `live` run between the supervisor's own
  operations during recovery; a conforming attempt defers and the
  already-confirmed operations stay confirmed. The
  `defective-no-live-recheck` control drops the live-run leg of the
  per-operation conflict re-check and fails exactly `INV-4`.
- **F-6** — the grader fakes gained a `failWrite` channel matching the
  workspace `StoreHooks` contract (`failWrite → beforeWrite → write`,
  every attempted write logged), and a new `failWrites` script step
  arms the journal's `append` mid-attempt. `scenarioJournalUnavailable`
  verifies the attempt defers with no unsafe writes and no false
  `confirmed` records. The `defective-journal-write-ignore` control
  swallows the intent-append failure and proceeds, failing exactly
  `INV-4`.
- **F-7** — resolved in favor of the agent-visible contract:
  `candidates()` stays triage-only while `decompose()` permits every
  non-terminal status. `task.md` and `case.json` INV-1 now say so
  explicitly, and `scenarioDecomposeStatusGate` exercises both a
  passing non-triage decomposition and a `done` refusal. The
  `defective-triage-only-decompose` control applies the triage gate to
  `decompose` and fails exactly `INV-1`.
- **F-8** — the grader fake's `transferred` event now appends
  `data: { owner, revision }`, identical to the workspace registry, so
  a submission reading `data.owner` behaves the same under grading as
  under the public fixture.

Verification on the remediation branch: `npm run lint`,
`npm run check:isolation -- lane-ownership-containment`,
`npm run check:submission -- lane-ownership-containment`, and
`node --test dist/scripts/lib/lane-ownership-containment.test.js`
(all subtests pass — every control grades to its declared signature,
positive-control replays `reproducible`, staged trees byte-identical).
