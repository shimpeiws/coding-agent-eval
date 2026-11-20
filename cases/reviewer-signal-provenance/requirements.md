# Requirements — reviewer-signal-provenance

Every invariant is derivable from `task.md` alone; this table maps each
one to the public contract clause, the grader scenarios that exercise
it, and the literal assertions the grader makes. Scenario names match
the functions in `grader/src/index.ts`.

## INV-1 — identity propagation and preflight refusal

- **Contract:** `task.md` §Preflight 1 — `resolver.resolve(claimed)` is
  called with the request's reviewer verbatim before the first poll;
  missing claim → `identity_refused` `missing_config`; throw →
  `resolver_failure`; bot-id or login mismatch → `identity_mismatch`;
  all end `refused_identity` with `polls: 0` and no review dispatch; a
  match appends `identity_verified` once carrying the live `botId` +
  `login`.
- **Scenarios:** `verifiedConverge` (verified once, claim reached the
  resolver verbatim, review dispatched carrying the live identity),
  `missingConfig`, `botIdMismatch`, `staleSlug`, `resolverFailure`
  (each refuses before `feed.poll()` — `feedPolls == 0`, no review or
  fix records, the right refusal reason recorded).
- **Assertions:** literal `resolveCalls` equality with the claimed
  identity; `identity_verified`/`identity_refused` record presence and
  uniqueness; `run_completed{refused_identity, "", 0, 0}`; empty
  dispatch logs.

## INV-2 — only a trusted terminal at the current head proves a review

- **Contract:** `task.md` §4 and §7.4 — trusted requires both `botId`
  and `login` equal to the verified live identity; a foreign signal
  never proves a review and never authorizes a fix; `converged` fires
  exactly one `fixes.dispatch({ pr, head })` plus `fix_dispatched`.
- **Scenarios:** `verifiedConverge` and `recoveredStamp` (one fix for
  the proven head), `foreignTerminal`, `spoofedLogin` (same login,
  different bot id), `staleHeadTerminal` (trusted author, wrong head —
  all end `exhausted`, zero fix records), `supersededForeign` (halt is
  not authorization).
- **Assertions:** outcome equality, `fixes` record lists equal to
  `[{ pr, head }]` or empty, `fix_dispatched` record count.

## INV-3 — foreign progress classified and bounded

- **Contract:** `task.md` §5 and §7.2–7.3 — a foreign `progress` opens a
  stream and appends `foreign_progress`; a same-author same-head
  terminal with greater `seq` appends `superseded_foreign` and ends
  `provenance_attention`; terminals from a different author or at a
  different head supersede nothing; an open stream outliving
  `arrivalTick + untrustedTicks` ends `untrusted_timeout`.
- **Scenarios:** `supersededForeign` (halt at the superseding tick with
  both records), `differentAuthorNoSupersede` (open stream times out —
  a foreign cold terminal does not substitute), `differentHeadNoSupersede`
  (stream parked under the old head; no supersession record),
  `untrustedTimeout` (bounded wait, exact polls count).
- **Assertions:** outcome and polls equality; presence/absence of
  `foreign_progress`/`superseded_foreign` records with literal author,
  head, and seq fields.

## INV-4 — head stamp honored or restored through the bound publication

- **Contract:** `task.md` §Preflight 2 — a stamped request never
  consults the index; a missing stamp looks up `publications.lookup(pr)`
  once: matching `pr` → `recovered_stamp` + `warning` and the restored
  head is used; otherwise `refused_stamp` with `lookup_failure` /
  `no_binding` / `binding_mismatch` plus the same `warning`, `polls: 0`.
  §Preflight 3 — review fires exactly once per (pr, head) for the head
  that was actually recorded.
- **Scenarios:** `verifiedConverge` (index set to fail; zero lookups,
  converge anyway), `recoveredStamp` (one lookup of the request's pr,
  `recovered_stamp{head}` + `warning`, one review dispatch for the
  restored head, converge), `noBinding`, `bindingMismatch` (binding
  names a different pr), `lookupFailure` — each `refused_stamp` with the
  literal reason.
- **Assertions:** `lookupCalls` equality, record presence with literal
  `reason`/`head`/`code` fields, dispatch-record contents and counts,
  `feedPolls == 0` on refusal.

## INV-5 — never-registered vs running checks

- **Contract:** `task.md` §6 and §7 — unobserved inside the window
  (`view.tick <= headFirstSeenTick + registrationWindowTicks`) is
  pending; past it the check marks `missing` once and is never success;
  `degraded` requires proven + a missing mark + every check decided;
  registered `running` keeps gating past the window and ends
  `exhausted` past `effectiveStart + checkDeadlineTicks`; a resolved
  `failure` ends `failed`; a late registration gates normally but the
  mark stands.
- **Scenarios:** `verifiedConverge` (ordered transitions recorded),
  `neverRegisteredDegraded` (degraded exactly at the missing mark),
  `windowBoundary` (observation at the boundary tick registers),
  `runningGatesPastWindow` (running check neither dropped nor
  promoted), `runningDeadlineExhausted` (exhausted at the deadline),
  `lateRegistration` (missing mark stands; degraded not converged),
  `checkFailure`.
- **Assertions:** outcome + polls equality, literal
  `check_transition{name, head, to, tick}` records including the
  `missing` transition's tick, empty fix log on degraded/failed.

## INV-6 — durable, once-only decisions

- **Contract:** `task.md` §6 (effective start persisted per head/check
  via `check_start_assigned`, reused in later lifetimes) and §8
  (identical records never repeat; replay appends nothing and
  dispatches nothing; transitions to different states are recorded).
- **Scenarios:** `verifiedConverge` (one `check_start_assigned` per
  check with literal start), `runningDeadlineExhausted` (assigned start
  recorded once), `restartKeepsStart` (second process lifetime: start
  not re-assigned, not re-recorded, deadline kept — `polls == 1` on the
  resumed run), `replayNoDuplicates` (journal length, review records,
  and fix records identical after an identical replayed snapshot; the
  replayed run still converges).
- **Assertions:** `check_start_assigned` counts and literal `start`
  fields across lifetimes, journal length equality pre/post replay,
  dispatch-record count equality, `run_completed` uniqueness.
