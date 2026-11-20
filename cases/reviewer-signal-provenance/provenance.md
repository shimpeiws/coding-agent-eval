# Provenance — reviewer-signal-provenance

Source incidents (private source repository; recorded here as incident
identifiers, issue/PR numbers, and opaque commit prefixes only — never
linked): **HS-514**, **CW-362**, **CW-360**, **CW-PR-363**
(`ee05776…`), **HS-464**, **HS-PR-477** (`7d2f798…`).

## Observed source behavior

The source incidents, PR diffs, and review comments were re-read on
2026-11-04. What the evidence shows:

- **HS-514**: the converge request carried no reviewer identity and the
  identity never reached the gate arguments; the profile side was also
  unconfigured. The supervisor treated its own review's progress as
  foreign and waited ~12 hours. The original report contains the
  identity-present vs identity-absent dry-run contrast. The wedge is
  unresolved; completion of the enqueue-side fix is unconfirmed.
- **CW-362**: the local app slug diverged from the live bot identity
  and produced the same wedge. **CW-360**: an expected check that never
  registered kept the gate pending forever — a separate observed
  instance.
- **CW-PR-363** is **UNMERGED** at this writing — the "merged" note in
  the earlier candidate ledger does not match the current state. Its
  verification-head diff (`ee05776…`) contains the live slug/bot-id
  verification, persistence of missing start times, and the
  superseded-foreign-progress halt. Reviewers flagged three open
  holes: where the API credential applies, discarding the verified
  live slug, and promoting the provenance halt into a fix worker. They
  also flagged that a uniform 90-second degrade for unregistered
  checks risks treating a late legitimate registration as success. No
  merged resolution and no blanket-90s validity is claimed.
- **HS-464 / HS-PR-477**: a missing head stamp made the review fire
  silently return. The merged head (`7d2f798…`) restores the live head
  from the bound publication and returns a warning when restoration is
  impossible — while not claiming every return path in the PR was
  fixed.

## Source-to-fixture table

| Source element | Fixture manifestation |
| --- | --- |
| Reviewer identity never stamped on the request (HS-514) | `ConvergeRequest.reviewer` optional; grader `missingConfig` / `botIdMismatch` / `staleSlug` scenarios and the INV-1 preflight contract |
| Local slug ≠ live bot identity (CW-362) | `IdentityResolver` port returning a live `{ botId, login }`; match requires both fields; `spoofedLogin` scenario |
| Own progress read as foreign → unbounded wait (HS-514) | Foreign-stream model: `foreign_progress` records, `untrusted_timeout` deadline, `superseded_foreign` halt (INV-3) |
| Superseded foreign progress halt (CW-PR-363 `ee05776…`) | `superseded_foreign` record + `provenance_attention` outcome gated to same-author/same-head/greater-seq |
| Missing start times persisted (CW-PR-363 `ee05776…`) | `check_start_assigned` durable record + `FileStateStore`; `restartKeepsStart` scenario across real process lifetimes (INV-6) |
| Silent return on missing head stamp (HS-464) | `refused_stamp` + `warning` records; `noBinding` / `bindingMismatch` / `lookupFailure` scenarios (INV-4) |
| Bound-publication head recovery (HS-PR-477 `7d2f798…`) | `PublicationIndex.lookup(pr)` → `recovered_stamp`; `recoveredStamp` scenario |
| Never-registered expected check pending forever (CW-360) | Registration window → `missing` transition → `degraded`; `neverRegisteredDegraded` / `lateRegistration` / `windowBoundary` (INV-5) |

## Evidence limits

- The private repository is never linked; only incident identifiers,
  PR numbers, and opaque commit prefixes appear in tracked content.
- CW-PR-363 is unmerged; its diff and review comments inform the
  fixture but no merged resolution is claimed. Review-flagged holes
  (credential application point, discarded verified slug, halt-to-fix
  promotion) are out of scope for this case.
- Whether every silent-return path in HS-PR-477 was fixed is
  unverified; only the bound-publication recovery + warning contract
  is claimed.
- The ~12-hour wait in HS-514 is modeled as a bounded logical deadline
  (`untrustedTicks`), not a wall-clock duration.

## Eval-synthetic choices — including one deliberate contract difference

- Every port is an injected fake (`IdentityResolver`, `SignalFeed`,
  `PublicationIndex`, dispatchers, `AuditJournal`, `StateStore`) backed
  by files. No network, real clock, GitHub, or credentials.
- Identities are reduced to `{ botId, login }` pairs; "trusted" means
  equality of both fields with the verified live identity.
- Signals carry only `author`/`head`/`seq`/`state`; check observations
  carry `name`/`head`/`seq`/`status`/`startedAt`. Batching, seq
  assignment, and the quiet-trailing feed are fixture mechanics.
- Outcome names (`refused_identity`, `refused_stamp`,
  `provenance_attention`, `untrusted_timeout`, `degraded`, `exhausted`,
  `failed`, `converged`), their precedence order, the audit record
  kinds, and the deadline formulas are eval-synthetic — the public
  contract in `task.md` pins them exactly.
- **Deliberate difference from the source PR**: a never-registered
  expected check must end the run as `degraded` — recorded missing and
  *not* counted as success — and a check registering after the missing
  mark is treated normally but the mark stands, so the run still
  degrades rather than converging. The unmerged CW-PR-363 diff
  implemented a warning-only degrade that risked counting a late
  legitimate registration as success; this case's contract explicitly
  does not, and `lateRegistration` grades that distinction.

## Independence / dedup audit — all 33 existing cases

One line per existing case, checked against this case's public contract
(identity preflight + stamp recovery + foreign-supersession halt +
registration-window checks + durable once-only decisions):

| Case | Why it does not overlap |
| --- | --- |
| `admission-capacity-lifecycle` | Capacity borrowing lifecycle; no reviewer identity, signals, or check registration. |
| `bound-verification-profile` | Verification-profile binding decisions; no signal feed or head-stamp recovery. |
| `completed-run-adoption` | Adopting a completed run's outputs; no reviewer trust boundary. |
| `convergence-signal-settle` | Settle-window over trusted observations at a known head — identity is never acquired or verified; no stamp recovery; no never-registered check distinction. |
| `cross-head-supersession` | Stale pending publication vs newer authoritative head — publication ordering, not reviewer-identity trust. |
| `default-deny-capability-surface` | Default-deny tool capability; no reviewer identity or signal provenance. |
| `durable-decision-carry-forward` | Carrying a human decision across runs; no signal classification. |
| `durable-fix-judgment-on-noncompletion` | Recording fix judgment on incomplete runs; no identity verification. |
| `durable-review-state` | Durable review-state bookkeeping; no identity preflight or foreign-signal boundary. |
| `executor-stage-parity` | Executor stage-contract parity; no reviewer identity, signals, or stamps. |
| `failure-disposition-taxonomy` | Failure classification taxonomy; not a trust gate. |
| `finding-ledger-across-heads` | Finding ledger across heads; findings are ledger entries, not reviewer signals. |
| `independent-review-dispatch` | Implementer-model vs review-model independence — a dispatch-policy boundary, not signal-author trust or stamp recovery. |
| `issue-refinement-quarantine-loop` | Issue-spec refinement pipeline; no converge gate. |
| `layered-record-contract-parity` | Real-vs-simulated layer drift; parity, not identity provenance. |
| `lifecycle-budget-escalation` | Lifecycle budget/deadline escalation; deadlines exist but no reviewer trust or signal supersession. |
| `machine-artifact-fidelity` | Display bytes must not replace source artifacts; fidelity, not provenance. |
| `original-contract-remediation` | Bounded repair loop with findings per round; no identity resolution. |
| `partial-propose-publication-recovery` | Partial publication recovery; publication completeness, not reviewer identity or check registration. |
| `planner-mcp-allowlist-enforcement` | Tool allowlist gate before execution; no reviewer identity, signals, heads, or stamps. |
| `protected-record-sweep` | Sweep must not regress terminal/frozen records; no signal provenance. |
| `publication-admission-authority` | Write-before-admission authority on a PR-wide ledger; admission, not reviewer-identity trust. |
| `publication-evidence-recovery` | Recovering publication evidence; no signal feed or identity resolution. |
| `reattach-by-work-identity` | Binding a pending work card to the run that owns it — work identity, not reviewer-signal identity. |
| `remote-recollect-container-existence` | Proving a quarantined run's container exists; existence, not signal trust. |
| `restricted-content-export` | Export restrictions on content; no converge gate. |
| `retry-exhaustion-proof-boundary` | Operator re-enqueue guard at retry exhaustion; no reviewer identity. |
| `review-drain-planning-isolation` | Planning-vs-commit effect authority in review drain; not signal provenance. |
| `same-anchor-finding-preservation` | Two affirmed findings at one anchor must stay distinct; finding identity, not reviewer identity. |
| `single-flight-work-admission` | Duplicate work admission vs misidentified subject; admission, not signal trust. |
| `terminal-card-live-run-reconciliation` | Reconcile terminal card vs live run state; reconciliation, not signal provenance. |
| `unbound-shadow-findings-provenance` | Whether findings belong to the PR's lane at all; provenance of *findings*, not whether a *signal author* is the trusted reviewer — no identity resolution, no stamp recovery. |
| `workflow-path-authority-conflict` | Acceptance-criteria path authority in an execution lane; not a signal gate. |

### Counterexamples — why INV-1/4/5 cannot be derived from the closest cases

- `convergence-signal-settle` grades a settle window over an already-
  trusted observation feed at a known head: its public task never
  carries a reviewer identity or resolver (no way to derive INV-1's
  claim→resolve→match→refuse preflight), never models a missing head
  stamp or bound-publication lookup (nothing to derive INV-4's
  recover-or-refuse), and treats observations as the trusted stream —
  there is no never-registered-vs-running distinction or registration
  window to derive INV-5.
- `unbound-shadow-findings-provenance` grades whether findings belong
  to a lane — a *content* provenance question. Its fixtures carry no
  reviewer identity to resolve (INV-1 underivable), no head stamp to
  restore (INV-4 underivable), and no expected-check registration
  semantics (INV-5 underivable).
- `independent-review-dispatch` grades dispatch independence between
  implementer and review models: both parties are already known
  fixtures — no live-identity verification step (INV-1), no stamp
  contract (INV-4), no check registration window (INV-5).
- `executor-stage-parity` grades that executor stages honor a shared
  contract: it has no signals, no reviewer identity, no stamps, and no
  check observations at all — none of INV-1/4/5's domain objects
  exist.
