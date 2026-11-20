# Issue-222 readiness gate — four audited Mode A cases

Readiness gate executed 2026-11-04 on `origin/main` at base commit
`fd50955` (the merge of blocking repair PR #220), under issue #222
Phase 1. Executor: a Devin agent session in worktree `issue-222-agent`,
independent of the four implementation runs (#211/#213/#214/#215), the
independent audit (#216/#217), and the F-1/F-2 repair (#218/#220). No
model was run; Phase 2 Frontier trials remain gated on this PR merging
and are not attempted here.

This document is the per-case decision record the issue requires. The
decisions below are **gate decisions by this session**, not human
maintainer approval — the status promotions take effect only when this
PR merges after CI and maintainer review, per the issue's Phase 1
instructions.

## Prerequisite check

All prerequisite PRs are merged and the worktree base is the merge
commit of the blocking repair:

| PR | State | Content |
| --- | --- | --- |
| #211 | merged 2026-11-04 | `finding-disposition-evidence` implementation |
| #213 | merged 2026-11-04 | `reviewer-signal-provenance` implementation |
| #214 | merged 2026-11-04 | `shared-bus-attribution-supervision` implementation |
| #215 | merged 2026-11-04 | `lane-ownership-containment` implementation |
| #217 | merged 2026-11-04 | independent audit report (#216) |
| #220 | merged 2026-11-04 | F-1/F-2 blocking repair (#218) |

## Independent F-1/F-2 closure (required before `shared-bus-attribution-supervision` promotion)

F-1/F-2 were re-verified against the agent-visible contract and the
private grader on the post-#220 tree, not inferred from green CI:

- **F-1 (closed — inspection plus executed conforming-control
  witness).** `task.md` clause 3 now states that every attributed
  event **is recorded** as a `kind: "event"` evidence entry, upon
  observation and in arrival order — including the event that ends the
  run — carrying `session` = the own session id, `name` = the event's
  `kind`, and `payload` verbatim when the event carries one. Re-read
  against the grader's `evidenceEvents` assertion
  (`grader/src/index.ts:219-236`): the grader asserts the filtered
  `kind === "event"` list exactly — count, positional order,
  `session === OWN`, `name`, and verbatim payload when present — so the
  mandatory-recording wording now matches what is graded. No assertion
  was weakened to remove the discrepancy. The executable witness is the
  control set run in this session: the reference **and** the
  structurally independent alternative — two clause-3-conforming
  implementations written in different styles — both pass every
  `evidenceEvents` assertion, so a conforming implementation is not
  false-failed. The residual is honestly stated: wording-to-assertion
  consistency is inherently an inspection property, and no automated
  `task.md`↔grader consistency guard exists — a future divergence
  would not be caught by CI. Recorded as a known limitation below, not
  silently resolved.
- **F-2 (closed).** `["create", "subscribe"]` is asserted in all three
  INV-1 observations (`scenarioHappy`, `scenarioReadyLate`,
  `scenarioConnectTimeout`); `scenarioCreateFailed` correctly carries no
  such edge because a conforming run legitimately produces no
  `subscribe` op there. The new negative control
  `controls/defective-subscribe-before-create` differs from the
  reference only in calling `stream.subscribe()` before
  `client.createSession()`, is registered in `case.json`
  (`singleDefects`), `controls/README.md`, and the case regression with
  declared signature `["INV-1"]`; the grader unit test's `subscribeEarly`
  flag fails exactly `["INV-1"]`. Both were exercised in this session
  (evidence table below) — the false-pass hole is closed by test, not
  by inspection alone.

## Verdict matrix

| Case | Audit verdict (#216) | Blocking findings | Gate decision |
| --- | --- | --- | --- |
| `finding-disposition-evidence` | ready | none | **READY** — promoted |
| `reviewer-signal-provenance` | ready | none | **READY** — promoted |
| `shared-bus-attribution-supervision` | fix-required | F-1, F-2 (closed by #220, re-verified) | **READY** — promoted |
| `lane-ownership-containment` | ready | none | **READY** — promoted |

All four `case.json` files change `"status": "draft"` → `"ready"` in
this PR. No other case definition, frozen result, experiment
configuration, or submission content is modified.

## Reproducibility evidence (executed in this session)

| Command | Result |
| --- | --- |
| `npm run lint` | pass — strict `tsc --noEmit`, no diagnostics |
| `node --test dist/scripts/lib/lane-ownership-containment.test.js` | 14/14 pass |
| `node --test dist/scripts/lib/reviewer-signal-provenance.test.js` | 14/14 pass |
| `node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js` | 14/14 pass — includes `defective-subscribe-before-create` grading exactly `["INV-1"]`, reference replay `reproducible`, staged trees byte-identical |
| `node --test dist/scripts/lib/finding-disposition-evidence.test.js` | 13/13 pass |
| `check:isolation` (each of the four slugs) | isolation ok ×4 |
| `check:workspaces` (the four slugs) | install, build, public tests ok ×4 |
| `check:submission` | sharing ok — 5 tasks, unchanged |
| `shared-bus` grader `npm run test:unit` | 2/2 pass — conforming impl passes all invariants; `subscribeEarly` fails exactly `["INV-1"]` |
| ready-set delta, `fd50955` → this branch | newly ready = exactly the four audited cases; no case lost `ready`; 37/37 ready |
| `run-controls.js` on the four slugs | `0 case(s) skipped` — before the flip all four printed `skipped (status=draft)`; grading itself reports `environment_error` because the maintainer-local sealed `.eval-cache/npm` is unpopulated in this fresh worktree — an environment limitation, not a case result (the per-case regressions grade every control via the ambient cache and pass) |

`case.json.status` consumers were enumerated for this gate: the only
code reader is `scripts/run-controls.ts:26`, which skips non-ready
cases in the controls sweep. Experiment configs
(`experiments/*.config.json`) enumerate case slugs explicitly and
`generatePlan` (`runner/lib/experiment.ts:589`) reads `graderDir` but
not `status` — trial eligibility remains a documented policy gate, not
a code-enforced one. `check:submission` and `stage-submission` read
invariant ids, not `status`; the `submission/` tree is unchanged
(verified clean above).

Each per-case regression stages every control over the workspace,
isolation-scans it, installs offline, runs the public tests, grades it
against its declared invariant signature, verifies the staged tree is
byte-identical after grading, and replays positive controls asserting
`reproducible` — covering the issue's provenance-independent gates for
controls, isolation, deterministic replay, and staged-tree
immutability. Root `npm test` was not run locally (memory-constrained
machine); CI runs the full suite on this PR.

The audit's per-case contract/provenance/grader analysis
(`docs/reviews/issue-216-mode-a-case-audit.md`) and each
`cases/<slug>/review.md` verdict were re-read; the audit's
recommendations were treated as inputs to this gate, not as the
promotion decision itself — the decisions above rest on this session's
re-executed evidence plus the recorded audit reasoning.

## Nonblocking finding dispositions (linked: #219)

None of F-3–F-9 can produce a false judgment for a contract-conforming
implementation (the audit's blocking criterion), so none gates
promotion; all remain **open**, tracked by issue #219 — they are
documented here, not silently resolved:

- **F-3** (`shared-bus`): abort evidence `session === OWN` requirement
  is grader-asserted but only implied by the workspace types — pin in
  `task.md` or relax the check. Deferred to #219.
- **F-4** (`shared-bus`): three untested contract corners — `ready` at
  exactly `connectTimeoutTicks`, stream `error` after terminal,
  `cancelAt` racing `maxTicks`. Deferred to #219.
- **F-5** (`lane-ownership`): the `launch` script action is defined but
  never scripted — mid-attempt live-run deferral is ungraded. Deferred
  to #219.
- **F-6** (`lane-ownership`): journal unavailability → `deferred` is
  unpinned by any write-failure channel in the grader fakes. Deferred
  to #219.
- **F-7** (`lane-ownership`): decompose status gate differs between
  `task.md` (any owned non-terminal card) and INV-1's wording ("only
  triage cards") — ungraded today; a maintainer must pin the intended
  set. Deferred to #219.
- **F-8** (`lane-ownership`): grader fake's `transferred` event data is
  `{to}` vs the workspace fake's `{owner, revision}` — affects only
  implementations reading undocumented fixture internals. Deferred to
  #219.
- **F-9** (`finding-disposition`): input-validity clauses (duplicate
  ids throw, empty `head`/`commit` throws, empty findings → no
  probes/writes) are pinned in `task.md` but ungraded. Deferred to
  #219.
- **`diagnostic` evidence ambiguity** (`shared-bus`, surfaced as
  PR #220 review finding FIND-003): the reference — and therefore every
  control — records `kind: "diagnostic"` entries for allowlist-out
  `diagnostic` events while clause 3 says foreign events are "never
  recorded". The grader asserts neither direction, so no false
  judgment is possible today. Deferred alongside F-3/F-4; #219's
  F-3/F-4 work should pin the clause or relax it explicitly.

## Scope notes

- Phase 2 (Frontier trials) is not started: it is gated on this
  readiness PR merging, per the issue. No experiment configs,
  manifests, or runner invocations were added.
- The existing five-case `submission/` package and all frozen
  experiment artifacts are untouched (`check:submission` clean).
- Historical case definitions are unchanged; the diff is limited to the
  four `case.json` status flips and this record.
- **Known limitation (review finding, recorded not resolved):** no
  automated guard checks `task.md` wording against grader assertions —
  the F-1 class of task↔grader divergence would not be caught by CI if
  reintroduced. A wording↔assertion consistency check is a candidate
  follow-up alongside #219's coverage work.
