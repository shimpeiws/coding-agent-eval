# Independent readiness review — 2026-11-04

Review under #216 of the implementation delivered by #213 and merged in
PR #213 (issue #207). Reviewer: a Devin agent run for #216 in a fresh
session and worktree, independent of the implementation run. This
document records the materials examined, the derived contract, the
grader comparison, the independently executed evidence, and the audit
decision. It is not a model trial and makes no claim about model
behavior. The case stays `"status": "draft"`; readiness promotion is a
human gate.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts`, `grader/src/driver.ts`, `grader/src/fakes.ts`
- `workspace/` (types, injected ports — `IdentityResolver`,
  `SignalFeed`, `PublicationIndex`, dispatchers, `AuditJournal`,
  `StateStore` — throwing starter, public tests)
- `controls/` reference, alternative, combined defective, and all eight
  single-defect overlays (`identity-drop`, `local-slug`,
  `foreign-terminal`, `silent-stamp`, `pending-forever`,
  `running-success`, `restart-reset`, `refuse-all`)
- `scripts/lib/reviewer-signal-provenance.test.ts`

## Derived contract (agent-visible only)

Derived before reading maintainer-only material: `createSupervisor` is
the public API; identity is resolved before the first poll and must
match on both `botId` and `login`; missing claims, resolver failures,
mismatches, and stale slugs refuse as `refused_identity` with `polls:
0`; only a trusted terminal at the current head authorizes review/fix;
foreign streams are recorded and bounded (same-author/same-head/
greater-seq supersession ends `provenance_attention`); missing head
stamps recover only through the bound publication or refuse with a
warning; never-registered checks become `missing` past the
registration window while running checks keep gating to
`checkDeadlineTicks`; decisions persist across restarts and identical
replays append nothing.

## Scenario → expectation matrix (derived, then compared)

| # | Derived expectation | Grader coverage | Match? |
| --- | --- | --- | --- |
| M1 | Identity resolved before first poll; both `botId`+`login` must match; verified → `identity_verified` once | `scenarioVerifiedConverge` | yes |
| M2 | Missing claim / bot-id mismatch / stale slug / resolver failure → `refused_identity`, `polls:0`, no review | `scenarioMissingConfig`/`BotIdMismatch`/`StaleSlug`/`ResolverFailure` | yes |
| M3 | Login-spoofed author (login match, botId differs) is foreign | `scenarioSpoofedLogin` | yes |
| M4 | Trusted terminal at current head proves review → converge + one fix dispatch | `scenarioVerifiedConverge` | yes |
| M5 | Foreign terminal / stale-head terminal authorizes nothing | `scenarioForeignTerminal`/`StaleHeadTerminal` | yes |
| M6 | Same-author/same-head/higher-seq foreign terminal → `superseded_foreign` + `provenance_attention` | `scenarioSupersededForeign` | yes |
| M7 | Different-author or different-head terminal supersedes nothing | `scenarioDifferentAuthorNoSupersede`/`DifferentHeadNoSupersede` | yes |
| M8 | Open foreign stream past `arrivalTick + untrustedTicks` → `untrusted_timeout` | `scenarioUntrustedTimeout` | yes |
| M9 | Missing stamp recovers via bound publication → `recovered_stamp` + warning + review once | `scenarioRecoveredStamp` | yes |
| M10 | Unrecoverable stamp (no binding / mismatch / lookup failure) → `refused_stamp` + warning | `scenarioNoBinding`/`BindingMismatch`/`LookupFailure` | yes |
| M11 | Never-registered check past window → `missing` → run `degraded`, never converges | `scenarioNeverRegisteredDegraded` | yes |
| M12 | Window boundary honored (no early missing) | `scenarioWindowBoundary` | yes |
| M13 | Running check gates past window; past `checkDeadlineTicks` → `exhausted` | `scenarioRunningGatesPastWindow`/`RunningDeadlineExhausted` | yes |
| M14 | Late registration after `missing` treated normally but mark stands → still degraded | `scenarioLateRegistration` | yes |
| M15 | Resolved check `failure` → `failed` | `scenarioCheckFailure` | yes |
| M16 | Assigned check start persists across restart; identical replay appends nothing | `scenarioRestartKeepsStart`/`ReplayNoDuplicates` | yes |

## Grader comparison

All 24 scenarios traced to `task.md` clauses — no hidden requirements,
and no fused-incident ambiguity: the combined source incidents are
exercised through disjoint scenario paths, each judging one semantic.
Exact-tick assertions on `check_transition` and `check_start_assigned`
are contract-derived — `view.tick` is the feed-owned logical clock and
the only way to observe a signal, so the recorded tick is forced by the
fixture, not chosen by the implementation. Registration-window,
running-past-window, running-deadline, and late-registration
boundaries are each scenarioed; the `lateRegistration` scenario
correctly grades the deliberate divergence from the unmerged
CW-PR-363 behavior (degrade, not warn-and-continue).

## Findings

None material. Recorded notes:

- Provenance correctly records CW-PR-363 (`ee05776…`) as **UNMERGED**
  with its three review-flagged holes out of scope — the earlier
  candidate ledger's "merged" note is corrected in this file.
- The deliberate contract divergence from the unmerged PR is
  documented in `provenance.md` and pinned openly in `task.md`, so it
  is a fair requirement, not a hidden one.

## Control signatures (independently executed)

`node --test dist/scripts/lib/reviewer-signal-provenance.test.js` —
see the issue-216 audit report for the fresh run; signature table:

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1..INV-6 |
| defective-identity-drop | fail | INV-1 |
| defective-local-slug | fail | INV-1 |
| defective-foreign-terminal | fail | INV-2, INV-3 |
| defective-silent-stamp | fail | INV-4 |
| defective-pending-forever | fail | INV-5 |
| defective-running-success | fail | INV-5, INV-6 |
| defective-restart-reset | fail | INV-6 |
| defective-refuse-all | fail | INV-1..INV-6 |
| starter | fail | INV-1..INV-6 |

`defective-running-success`'s collateral INV-6 failure is the
documented restart-probe interaction, not a signature error.
`npm run check:isolation -- reviewer-signal-provenance` — no findings.

## Novelty

Re-checked against the closest neighbors: `convergence-signal-settle`
grades settle timing over an already-trusted feed with no identity,
stamp, or registration semantics; `unbound-shadow-findings-provenance`
grades finding provenance, not reviewer-identity trust;
`independent-review-dispatch` grades dispatch policy between known
parties. None derives INV-1/4/5. Distinct.

## Decision

**ready** — complete contract, honest and precisely-bounded
provenance, 24-scenario grader with real process boundaries, full
control matrix reproduced independently.
