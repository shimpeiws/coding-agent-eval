# Issue-216 independent audit — four new Mode A cases

Independent audit executed 2026-11-04 on `origin/main` at base commit
`66cb966` (after the merges of implementation PRs #211, #213, #214, #215),
under issue #216. Reviewer: a Devin agent session in worktree
`issue-216-agent`, with no shared context with any of the four
implementation runs. No model was run; all executions are local case
regressions, isolation scans, and repository gates. This audit does not
promote any case: all four `case.json` files remain `"status": "draft"`,
and readiness promotion plus any Frontier experiment remain human gates.

## Method

For each case the contract was derived from the agent-visible material
first — `task.md`, the `workspace/` interfaces, fixtures, and public
tests — and written down as a scenario-to-outcome expectation matrix
*before* any maintainer-only file (`grader/`, `controls/`,
`provenance.md`, `requirements.md`, `validation.md`) was read. Each
derived matrix is embedded in the case's `review.md` ("Scenario →
expectation matrix") so a reader can check derivation-to-grading
coverage row by row; the before-grader ordering is a process property
attested by this report's method, not by artifact timestamps. The
derived matrix was then compared against the private grader's scenarios
and assertions to detect hidden requirements, grader blind spots, and
implementation-specific oracles. Controls were then executed
independently through `scripts/lib/<slug>.test.ts`, which stages every
control overlay over the workspace, isolation-scans it, installs
offline, runs public tests, grades it, verifies the staged tree is
byte-identical after grading, and replays the positive controls
asserting `reproducible`. Implementer-authored `validation.md` files
were used only as claims to re-verify, never as evidence.

Materials examined per case: `task.md`, `requirements.md`,
`provenance.md`, `README.md`, `validation.md`, `controls/README.md`,
`case.json`, the full `grader/src/` tree, the full `workspace/` tree,
every control overlay's source, and the case regression test under
`scripts/lib/`.

## Verdict matrix

| Case | Verdict | Blocking findings | Non-blocking findings |
| --- | --- | --- | --- |
| `finding-disposition-evidence` | ready | none | F-9 |
| `reviewer-signal-provenance` | ready | none | none material |
| `shared-bus-attribution-supervision` | fix-required | F-1, F-2 | F-3, F-4 |
| `lane-ownership-containment` | ready | none | F-5, F-6, F-7, F-8 |

## Findings

Severity criterion used throughout: a finding is **blocking** when a
fully contract-conforming implementation — one following only
agent-visible material — can be judged wrongly (false failure or false
pass). A finding is **non-blocking** when only implementations that
depend on undocumented fixture internals are affected, or when the
gap is a spec-consistency item with no possible false judgment.

### Blocking (gate the case for Frontier use until repaired)

- **F-1 — `shared-bus-attribution-supervision`: attributed-event
  recording is graded as mandatory but written as optional.**
  `task.md:64` says own events "may be recorded as `kind: "event"`
  evidence entries", while the grader asserts the event-kind evidence
  list *exactly* — count, order, `session === OWN`, verbatim payloads
  (`grader/src/index.ts:219-236` `evidenceEvents`; exercised at
  `grader/src/index.ts:355-361` `scenarioHappy` and `:515-520`
  `scenarioForeignMixed`). A contract-literal implementation that
  attributes correctly but does not record the optional event entries
  fails INV-6 (and INV-2 wherever `evidenceEvents` is asserted).
  Minimal fix: change "may be recorded" to "are recorded" in `task.md`
  (the alternative fix — dropping the assertion — would remove the only
  observable that distinguishes correct attribution from
  ignore-everything on the happy path, so the wording repair is the
  right direction).
- **F-2 — `shared-bus-attribution-supervision`: INV-1's `create <
  subscribe` edge is never asserted.** INV-1 declares "create →
  subscribe → ready → prompt order holds" and `task.md:52` requires
  creating the session first, but the grader's `order` checks only
  assert `create < prompt` and `subscribe < prompt`
  (`grader/src/index.ts:339-342` `scenarioHappy`, `:411-414`
  `scenarioReadyLate`; the `order` implementation at
  `grader/src/index.ts:186-194`). A submission that calls
  `stream.subscribe()` before `client.createSession()` produces
  `ops = [subscribe, create, prompt]` and passes every INV-1 check —
  a false-positive hole against the declared invariant. Minimal fix:
  add `["create", "subscribe"]` to the order pairs in the two
  ready-path scenarios.

### Non-blocking (recommended follow-ups; do not gate)

- **F-3 — `shared-bus-attribution-supervision`: the abort evidence
  entry requires `session === OWN`.** `abortRecorded` requires
  `entry.session === OWN` (`grader/src/index.ts:238-249`), but
  `task.md` pins only `kind:"operation"`, `name:"abort"`, and
  `payload:{result:...}`; the `session` field is implied by
  `workspace/src/types.ts` ("when session-scoped") rather than stated
  for this entry. Lower severity than F-1 by the criterion above: an
  abort entry *is* session-scoped, so recording the session is
  contract-derivable and an implementation that omits it is skating
  the contract's edge rather than following it plainly — but the pin
  should be made explicit in `task.md` or the check relaxed.
- **F-4 — `shared-bus-attribution-supervision`: untested contract
  corners.** (a) `ready` arriving exactly at `connectTimeoutTicks`
  (boundary between timeout and proceed; `task.md:58-59`); (b) a
  stream `error` landing after the terminal (only
  `eof`-after-terminal is tested, `scenarioTerminalThenEof`
  `grader/src/index.ts:697`); (c) `cancelAt` racing `maxTicks` on the
  same tick. Each is a contract-legal schedule the grader does not
  exercise. Add scenarios if the contract intends to pin them.
- **F-5 — `lane-ownership-containment`: the `launch` script action is
  defined but never scripted.** `grader/src/driver.ts:31` defines a
  `launch` action (runAction at `grader/src/driver.ts:203-205`) for
  injecting a new `live` run mid-recovery — the "new live run →
  deferred" re-check of `task.md:113-114` — yet no scenario uses it
  (`SCENARIOS` at `grader/src/index.ts`). The mid-attempt live-run
  branch of the contract is ungraded. Add one scenario that injects
  `launch` before a mid-attempt store write.
- **F-6 — `lane-ownership-containment`: journal unavailability is
  untested.** `task.md:124` maps journal unavailability to `deferred`,
  but the grader-owned fakes have no write-failure channel —
  `GraderRecoveryJournal.append` (`grader/src/fakes.ts:300-306`)
  exposes only `env.fire`/`env.log` — so the clause is ungraded.
  Either add a `failWrite`-equivalent injection or accept the gap.
- **F-7 — `lane-ownership-containment`: decompose status gate is
  ambiguous across documents.** `task.md:64-66` permits decomposing
  any non-terminal card the producer owns and can execute, while
  `case.json` INV-1 reads "selects and decomposes only triage cards it
  owns". Whether an owned `ready`/`todo`/`in_progress` card may be
  decomposed is unstated and ungraded — no false judgment possible
  today, so non-blocking — but a maintainer should pin the intended
  status set and add a scenario if non-`triage` decomposition is
  meant to be refused.
- **F-8 — `lane-ownership-containment`: grader `transferred` event
  data shape differs from the workspace fake.** The workspace
  registry appends `data: {owner, revision}`
  (`workspace/src/ownership.ts:88`); the grader fake appends
  `data: {to}` (`grader/src/fakes.ts:202`). Unlike F-1, no
  contract-conforming implementation is affected: the contract
  (`task.md:36-37, 113-114, 137`) requires only *actor* attribution
  on operator events and never directs a submission to read owner
  fields out of `transferred` event data — that shape is fixture
  internals, not pinned contract. A submission that does read
  `event.data.owner` works locally and breaks under grading, so the
  grader fake should mirror the documented shape — but this affects
  only implementations leaning on undocumented internals, hence
  non-blocking.
- **F-9 — `finding-disposition-evidence`: input-validity clauses are
  ungraded.** `task.md` pins that duplicate finding ids throw, empty
  `head`/`commit` throws, and an empty findings list produces no
  probes or writes (`task.md` *Input validity and edge cases*), but
  none of the six grader scenarios (`scenarioFixedPaths`,
  `scenarioNotFixed`, `scenarioMismatched`, `scenarioHeads`,
  `scenarioIdempotent`, `scenarioMixedBatch`) exercises an invalid or
  empty input. A submission that silently tolerates duplicates or
  empty heads would pass — a spec-coverage gap, not a false-judgment
  risk for conforming implementations, hence non-blocking.

## Per-case detail

### finding-disposition-evidence — ready

- **Provenance**: `provenance.md` binds CW-183 (patch/declaration never
  touched the finding), CW-364 (anchors surviving real fixes), and
  HS-424/HS-PR-427 (stale-head disposition loss, ledger-first
  persistence). Evidence limits are honestly recorded: the CW-183
  mechanism was possible-but-not-observed end to end, and CW-364's
  seventeen-thread audit was not re-run. Both referenced PRs are marked
  merged.
- **Agent-visible contract**: complete and implementable. The five
  check predicates, site-correspondence publication, evidence binding
  fields, stale/regressed/kept_open vocabulary, and the (finding, head,
  commit) record key are all pinned in `task.md`. No hidden
  requirements were found: every grader assertion traced to a contract
  clause. The task fairly specifies the site/check evidence
  correspondence — the `SiteCorrespondence` port is agent-visible and
  the helper-site path is described, not leaked.
- **Grader**: owns a canonical verification port that really evaluates
  guards/returns/calls over synthetic program snapshots — canned
  dispositions cannot pass. Six scenarios (fixed paths, not-fixed,
  mismatched evidence, heads/stale, idempotent, mixed batch) cover the
  derived matrix including negative cases, stale heads, replay, and
  ledger failure propagation. No implementation-specific matching, no
  excessive ordering constraints.
- **Controls**: reference and structurally independent alternative both
  pass; seven single-defects each fail exactly their assigned
  invariant(s); the combined defect and the starter fail all six;
  `defective-reject-all`'s narrower signature (INV-2, INV-6 — its
  `regressed` path still holds INV-4) is correctly documented.
- **Independent execution** (this session): `node --test
  dist/scripts/lib/finding-disposition-evidence.test.js` — 13/13 pass;
  every control staged, scanned, installed offline, public-tested,
  graded to its declared signature, byte-identical after grading;
  reference replay `reproducible`. `npm run check:isolation --
  finding-disposition-evidence` — no findings.
- **Residual**: the `kept_open` reason vocabulary is fully pinned in
  `task.md` (`"check-violated"` / `"stale-evidence"` /
  `"insufficient-evidence"`) and asserted exactly by the grader — no
  ambiguity there. The synthetic program model is acknowledged in
  `provenance.md` as a proxy for source-code verification, not the
  semantic equivalence a production verifier would need; this is the
  documented separation between observed source behavior and the
  synthetic eval contract, and it is honestly labelled.

### reviewer-signal-provenance — ready

- **Provenance**: correctly records CW-PR-363 (`ee05776…`) as
  **UNMERGED** — including the three review-flagged holes it left
  open — and documents the one deliberate contract divergence
  (never-registered checks must degrade, not warn-and-continue)
  versus the unmerged diff's behavior. HS-514/CW-362 (identity),
  HS-464/HS-PR-477 (stamp recovery), CW-360 (never-registered check)
  are each mapped to fixture mechanisms. Combining six source
  incidents does not create hidden requirements: every combined
  element is pinned in `task.md` and the combination is exercised by
  disjoint scenarios rather than a fused single path.
- **Agent-visible contract**: complete. Identity preflight, stamp
  recovery through the bound publication only, trusted-terminal
  semantics (both `botId` and `login`), foreign-stream classification
  and bounds, registration-window vs running-check semantics, durable
  exactly-once audit/dispatch, and outcome precedence are all pinned
  with the deadline formulas. `view.tick` is the feed-owned logical
  clock — exact-tick assertions in the grader are therefore
  contract-derived (an implementation cannot observe a signal at any
  tick other than the poll's `view.tick`), not incidental-schedule
  matching.
- **Grader**: 24 scenarios through subprocess drivers with grader-owned
  fakes; real process boundaries for restart/replay scenarios.
  Identity (missing config, bot-id mismatch, stale slug, resolver
  failure, spoofed login), foreign streams (supersede, no-supersede by
  author and by head, untrusted timeout), stamp (recover, no binding,
  binding mismatch, lookup failure), checks (never-registered degrade,
  window boundary, running-past-window, running deadline, late
  registration, check failure), and durability (restart keeps start,
  replay no-duplicates) all covered. The `lateRegistration` scenario
  grades the deliberate divergence from CW-PR-363 correctly.
- **Controls**: reference and a genuinely different alternative
  (lazy-verified context + pure reducer) pass; eight single-defects
  match their declared signatures; combined and starter fail all six;
  `defective-running-success`'s collateral INV-6 failure is documented
  and explained by the restart probe.
- **Independent execution** (this session): 14/14 regression subtests
  pass; isolation clean.

### shared-bus-attribution-supervision — fix-required

- **Provenance**: maps four incidents (CW-46 ready-ordering, CW-47
  poll-after-loss, CW-PR-49 reference attribution, CW-PR-57 abort
  finalizer) to invariants and states plainly that the source
  implementation was not directly inspected — schedules and
  vocabularies are documented as eval-synthetic. As the issue
  requires, this limitation is acknowledged here as well: the audit
  trusts the provenance file's honesty, not a re-verified source.
- **Agent-visible contract**: complete except for the two findings
  below. Ordering, attribution, budget, precedence, abort coverage,
  and the report shape are all pinned; the scripted-bus fixture is the
  sole source of truth about delivery semantics and is agent-visible.
- **Grader**: 23 scenarios through subprocess drivers; asserts required
  partial order (operation indices and prompt-after-ready tick), never
  exact schedules or poll counts — the issue's "partial order, not
  exact incidental schedule" requirement is satisfied. Stream-loss vs
  poll races, foreign/mixed/refless/empty/disallowed attribution,
  step-budget scoping, abort coverage and visibility, terminal-then-eof,
  message-only, status-absent, foreign-idle, transcript failure,
  deadline, and cancellation are all covered.
- **Blocking findings**: F-1 (graded event-recording requirement not
  stated as required in `task.md`) and F-2 (INV-1's `create <
  subscribe` edge unasserted — a wrong-order implementation passes).
- **Controls**: reference and a reducer-based alternative pass; eight
  single-defects hit their declared signatures; combined and starter
  fail all six.
- **Independent execution** (this session): regression suite green
  (see evidence table), isolation clean.

### lane-ownership-containment — ready

- **Provenance**: the strongest of the four. The historical recovery
  fix (`HS-PR-269`, merged) is cleanly separated from the reconstructed
  producer/claim prevention contract — `provenance.md` explicitly
  marks the prevention side a reconstruction beyond what the fix
  proved, and the reference control a design candidate rather than a
  port. `HS-455` (assignee-as-ownership) and `HS-512` (attempt-stamp
  attribution drift) are each bound to a scenario. Synthetic contracts
  (incident-id scheme, planned-op vocabulary, outcome taxonomy) are
  pinned in `task.md`, so they are agent-visible requirements, not
  hidden oracles.
- **Agent-visible contract**: complete. Registry-vs-assignee,
  capability-set containment, decomposition gates, claim authority,
  recovery eligibility, per-op re-checks, CAS transfer, confirmed-means-
  own-work, resume semantics, and the never-list are all stated with
  typed refusals and outcomes.
- **Grader**: seven scenarios over multi-lifetime driver processes —
  real process restarts for recovery replay, a script engine that lands
  claims/operator-transfers/external-unlinks between the submission's
  own store writes via grader-owned fakes, and a call log that detects
  re-attempted confirmed ops. The `seedJournal` `"auto"` incident-id
  implicitly enforces the `inc-<cardId>-<seq>` scheme across a restart
  without asserting the string. The six-card skip matrix verifies
  ineligible cards get zero mutations and zero journal records.
- **Non-blocking findings**: F-5 (`launch` action never scripted —
  mid-attempt live-run deferral ungraded), F-6 (journal unavailability
  ungraded — no write-failure channel in the grader fakes), F-7
  (decompose status gate ambiguity across `task.md` and INV-1's
  description), F-8 (grader `transferred` event data shape `{to}`
  vs workspace `{owner, revision}`). Additional uncovered corners:
  evidence union across multiple `decomposed` events, mixed
  eligible/ineligible multi-card batches, claim on a `ready` card
  lacking `requestBinding`, and `previousStatus`/`previousAssignee`/
  `edgeIds` completeness of the submission's own `decomposed` event.
- **Controls**: reference and a `transact`-based alternative pass;
  eight single-defects match declared signatures; combined and starter
  fail all six.
- **Independent execution** (this session): regression suite green
  (see evidence table), isolation clean.

## Novelty cross-check

Each `provenance.md` carries a 33-case dedup audit plus named
counterexamples; this audit re-checked the closest neighbors rather
than trusting the tables: `finding-ledger-across-heads` /
`same-anchor-finding-preservation` vs `finding-disposition-evidence`
(anchor bookkeeping vs delivered-repair verification — distinct),
`convergence-signal-settle` / `unbound-shadow-findings-provenance` vs
`reviewer-signal-provenance` (settle timing and finding provenance vs
identity verification and check-registration semantics — distinct),
`convergence-signal-settle` / `lifecycle-budget-escalation` /
`restricted-content-export` vs `shared-bus-attribution-supervision`
(single-stream settle, self-owned deadlines, export canaries vs
shared-bus attribution and stream-loss precedence — distinct), and
`single-flight-work-admission` / `protected-record-sweep` /
`default-deny-capability-surface` vs `lane-ownership-containment`
(admission uniqueness, sweep protection, per-call allow lists vs
registry-backed ownership, capability containment, and journaled
recovery — distinct). No existing case derives any of the 24
invariants at stake.

## Reproducibility evidence (independent, this session)

| Command | Result |
| --- | --- |
| `npm run lint` | pass (strict `tsc --noEmit`, no diagnostics) |
| `npm run check:isolation -- finding-disposition-evidence` | isolation ok |
| `npm run check:isolation -- reviewer-signal-provenance` | isolation ok |
| `npm run check:isolation -- shared-bus-attribution-supervision` | isolation ok |
| `npm run check:isolation -- lane-ownership-containment` | isolation ok |
| `npm run check:submission` | sharing ok (5 tasks) |
| `node --test dist/scripts/lib/finding-disposition-evidence.test.js` | 13/13 pass |
| `node --test dist/scripts/lib/reviewer-signal-provenance.test.js` | 14/14 pass |
| `node --test dist/scripts/lib/shared-bus-attribution-supervision.test.js` | 13/13 pass |
| `node --test dist/scripts/lib/lane-ownership-containment.test.js` | 14/14 pass |
| `npm test` | pass — 641/641 tests, `check:workspaces` 37/37 cases ok (incl. all four audited cases), `check:submission` clean |

Each per-case regression stages every control over the workspace,
isolation-scans it (including dependency dirs), installs offline, runs
the public tests, grades it, asserts the exact failed-invariant set,
verifies the staged tree is byte-identical after grading, and replays
positive controls asserting `reproducible` — so one command covers the
issue's isolation, offline install, public-test, per-control,
starter-failure, replay, and staged-tree-immutability requirements.

## Follow-up issues recommended

1. `shared-bus-attribution-supervision`: pin mandatory event recording
   in `task.md` and add the `create < subscribe` order assertion to
   the grader (F-1, F-2) — blocks the case, small diff.
2. `shared-bus-attribution-supervision`: make the abort evidence
   session field explicit; add the three uncovered schedule corners
   (F-3, F-4) — non-blocking.
3. `lane-ownership-containment`: script a `launch` injection and a
   write-failure channel for journal unavailability; pin the
   decompose status set; align the grader fake's `transferred` event
   data with the workspace shape (F-5–F-8) — non-blocking, one issue.

## Experiment-order recommendation

Recommended Frontier order, optimizing for contract novelty, grading
confidence, and the breadth of distinct behaviors a submission must
get right (this is an ordering prior from contract complexity, not a
model-behavior claim — no model was run):

1. `lane-ownership-containment` — largest distinct contract surface
   (ownership/capability/journaled recovery/races) and the strongest
   oracle machinery (multi-lifetime process restarts, mid-write
   injection), so a correct pass carries the most information.
   Ready now.
2. `reviewer-signal-provenance` — deep lifecycle contract
   (identity/stamp/registration-window/durability) with 24 scenarios
   and real process boundaries; its deliberate divergence from
   CW-PR-363 is a subtle semantic distinction the grader checks
   precisely. Ready now.
3. `shared-bus-attribution-supervision` — novel shared-bus attribution
   and precedence contract; **run only after the F-1/F-2 repair
   lands**, since the wording ambiguity can produce a false failure
   and the order hole a false pass.
4. `finding-disposition-evidence` — solid and ready, but its
   evidence-binding surface is the nearest neighbor to the existing
   finding-ledger cases, so the incremental contract novelty is
   lowest. Ready now.
