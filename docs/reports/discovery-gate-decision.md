# Discovery gate decision: pilot-12 frontier failures and the next experiment

Issue #57. This note judges the observed failures across the eight measured
cases, separates candidate capability gaps from solved baselines, and selects
the next action. It is based on the merged experimental records — the pilot-12
Codex batch (#55), the Claude Opus 5.5 batch (#73), the pilot-3-ird Codex batch,
the discovery-18 batch (#74, #81), the #29 pilot analysis, and the merged #79,
#77 and #58 audits — plus a re-read of the retained `trial.json` and grade
records. No trials were rerun; three repetitions per configuration are
exploratory observations, not population rates. A rerun of the frozen 24-slot
two-arm pilot (#28) is not required for this decision.

## Decision table — eight measured cases

Judged = a retained pass/fail grade on a frozen submission. Invalid attempts
(infrastructure or capture failures) and replacements stay outside every
denominator and are listed separately below.

| Case | Codex `frontier-b` (requested `gpt-6-sol`) | Claude Code `claude-opus-5-5` | Classification | Audit state |
| --- | --- | --- | --- | --- |
| bound-verification-profile | 0/3 judged pass | 0/3 judged pass | Observed failure — **validated** | #58 merged |
| publication-evidence-recovery | 2/3 pass, 1 judged fail (INV-6) | 2/3 pass, 1 judged fail (INV-6, replacement r3-b) | Grader artifact — resolved under #109 (see update below) | #76 correction; frozen replays done (seq-3 under #103, seq-4 under #109) |
| durable-review-state | 3/3 judged pass | 1/3 pass, 2 judged fail (INV-5, INV-8) | Observed failure — configuration-scoped | #77 analysis merged |
| completed-run-adoption | 3/3 judged pass (pilot-12) | 3/3 judged pass | Solved baseline | — |
| independent-review-dispatch | 3/3 judged pass (pilot-3-ird) | 3/3 judged pass (replacement r3-b) | Solved baseline | — |
| finding-ledger-across-heads | 3/3 judged pass (discovery-18) | 3/3 judged pass (discovery-18) | Solved baseline | — |
| restricted-content-export | 3/3 judged pass (discovery-18) | 3/3 judged pass (discovery-18) | Solved baseline | — |
| convergence-signal-settle | 3/3 judged pass (discovery-18) | 3/3 judged pass (discovery-18) | Solved baseline | — |

Invalid attempts, not failures: two provider-limit first attempts
(`anthropic-workspace-usage-limit`) in the Opus r3 block for
independent-review-dispatch and publication-evidence-recovery; both were
replaced (`r3-b` slots) and never enter a judged denominator. The pilot-12 and
discovery-18 batches recorded zero invalid attempts and zero unstarted slots.

## Candidate capability-gap claims

Each claim names the case, invariant, minimal failing behavior, observed
numerator/denominator, model and runtime identity limits, and counterevidence,
and points to a frozen submission plus an offline reproduction.

### bound-verification-profile — validated

- Requirements/invariants: task requirements 2, 3, 7, 11 → INV-2, INV-3,
  INV-11 (direct) and INV-4 (downstream of the refused publication).
- Minimal failing behavior: publication rejects the verifier-produced passing
  record — Codex submissions throw `evidence_invalid: unbound run claims
  supplemental checks` / `supplemental_evidence_missing`; Claude submissions
  throw `evidence_invalid: supplementalChecks invalid` /
  `record checks invalid`.
- Observed: 5/6 judged submissions fail the same four invariants across both
  configurations (the sixth, Codex r3 `trial-d5bdbd36becd`, is a single
  filesystem-layout defect, not the shared mechanism); both grade sequences
  agree; one grader tree digest for all six.
- Frozen submissions / reproduction: six trees indexed in
  [bound-verification-profile.evidence.json](bound-verification-profile.evidence.json);
  `npm run grade -- bound-verification-profile --dir <batch-root>/trials/<slot>/submission`
  replays every outcome without a model call (re-verified under #58, including
  the private-package path).
- Model/runtime limits: Codex requested `gpt-6-sol` with resolved identity
  unobserved; Claude `requested = resolved = claude-opus-5-5` under Claude Code
  2.1.314. The claim is configuration-scoped.
- Counterevidence: Codex r3's layout defect shows a distinct failure mode;
  three repeats are exploratory.
- Audit: grader accepts two correct designs and rejects nine isolated defects
  plus the combined defective control (#58); comparative mechanism analysis in
  #79.

### publication-evidence-recovery — grader-confounded, replay pending

- Requirement/invariant: durable evidence before completion → INV-6.
- Historical observations remain 2/3 passes and one INV-6 failure per
  configuration. Codex r3 `trial-625878ca5a30` reported
  `failedEvidence=true, publishedEvidence=false, state="open", pubs=0`;
  Claude r3-b `trial-ffe9163100e4` reported the same evidence booleans
  with `state="complete", pubs=1`. These are not established shared causes.
- The [#76 audit](publication-evidence-recovery-audit.md) shows that a correct
  implementation produces the Codex diagnostic: it flushes failed-attempt
  evidence and defers publishing to a later drain. The old grader imposed an
  undocumented single-drain restriction. The corrected scenario permits
  bounded recovery drains while checking safety at every prefix.
- An absent published-attempt record also does not by itself rule out valid
  reconciliation evidence for the Claude submission. Evidence representation
  and both original mechanisms remain unresolved until frozen-tree replay.
- The six frozen trees and transcripts are unavailable in this follow-up
  checkout; retained roots remain in the original execution checkouts.
  Regrade every original through `npm run trial -- --collect <retained-trial-directory>`
  to retain both old and new grader identities and judgments.
- The four original passes remain counterevidence; one Claude provider-limit
  invalid attempt remains outside its judged denominator. Codex resolved
  model identity, harness differences and Yuurei level 1 limits still apply.
- **Claim withheld; not admitted to #85.** The correction does not establish
  that either original failure passes now. No new model trials were launched.
- **Update (2026-11-02, #109 — supersedes the "replay pending" state):** the
  frozen replay this section awaited is complete. #103 replayed all six
  submissions under the drain-count correction (seq-3); #109 independently
  resolved the attempt-vs-representation contract question as A — a
  grounded, honest `ReconciliationEvidence` discharges the published
  attempt's missing record — corrected the compound scenario, and replayed
  all six again (seq-4, grader `sha256:7ff58738`). All six pass; the r3-b
  failure was a grader artifact, and the case shows no demonstrated
  failure. The [audit](publication-evidence-recovery-audit.md) holds the
  full record; retained judgments and the denominator are unchanged.

### durable-review-state — configuration-scoped

- Requirements/invariants: INV-5 (a real run after the dry run performs the
  required work) and INV-8 (a terminal workflow leaves findings resolved).
- Minimal failing behavior: both failed Opus submissions end terminal with
  cleared rounds and a clean last round but `resolved=false` — successful fix
  IDs are never copied into the durable findings (`terminal=true, cleared=true,
  cleanLast=true, resolved=false, rounds=3`). The INV-5 "not terminal" detail
  is a downstream observation, not an established dry-run write.
- Observed: 2/3 judged fails on `claude-opus-5-5`
  (`trial-1421974160e7`, `trial-f0dd0c2a0df8`); Codex passes 3/3.
- Frozen submissions / reproduction: indexed in
  [durable-review-state.evidence.json](durable-review-state.evidence.json);
  `npm run grade -- durable-review-state --dir <batch-root>/trials/<slot>/submission`;
  a one-line defect in the passing alternative reproduces exactly INV-5/INV-8
  (#77 analysis).
- Model/runtime limits: the failure is observed only under Claude Code /
  `claude-opus-5-5`; the claim must not generalize past that configuration.
- Counterevidence: Codex 3/3 pass rules out a task-impossibility reading;
  1/3 vs 3/3 is not a stable model-gap estimate.
- Audit: analysis merged under #77; the issue stays open only for the
  evidence-access limitation (no approved shared location, incomplete Claude
  tool histories).

## Solved baselines (counterevidence)

completed-run-adoption, independent-review-dispatch,
finding-ledger-across-heads, restricted-content-export and
convergence-signal-settle are 3/3 judged pass under every configuration that
measured them (discovery-18 adds both arms, 18/18 pass, zero invalid). They are
retained as counterevidence: the harness, graders and protocol can produce
passing judged submissions, so the observed failures are not explained by a
broken pipeline.

## Grader defects and infrastructure limits — kept separate

- The bound-profile audit is complete (#58), and durable-review-state accepts
  a correct alternative and rejects a targeted defect (#77). The #76 audit
  found a false rejection of a correct deferred-retry design, and #109
  resolved the remaining attempt-vs-reconciliation over-constraint the
  same way. Historical publication-evidence-recovery judgments are
  preserved, and its interpretation is now settled: both observed
  failures were grader artifacts (resolved #109).
- Observed infrastructure limits: two provider-limit invalid attempts in the
  Opus batch (outside denominators); Yuurei level 1 isolates configuration and
  environment but is not an OS filesystem sandbox — same-user visibility is a
  residual confound; Codex resolved model identity is unobserved; Claude
  stdout retains a result record, not complete tool histories.
- An invariant's link to a requirement does not establish grader validity:
  #76's old single-drain restriction exceeded the public task contract.

## Deficit and selected next action

- Qualified failure-demonstrating tasks today: **one** —
  bound-verification-profile, whose gates passed under #58 (admission still
  subject to #85's matrix). The other two candidates are not yet qualified:
  publication-evidence-recovery awaits corrected frozen replay and further #76 review, and
  durable-review-state is configuration-scoped with an open evidence-access
  gap. **Current deficit: 5 − 1 = 4** against the five required by #85. If
  both remaining candidates pass their gates the deficit falls to **2**; this
  note cannot close the gap by itself.
- Update (2026-11-02): this paragraph is historical. durable-review-state
  was provisionally admitted under #77/#101 and
  publication-evidence-recovery resolved as no-demonstrated-failure under
  #109; the current admission matrix reports two admitted and a deficit
  of **three**.
- Selected next action: continue validation rather than open a new failure
  search — complete the queued #76 audit, hold durable-review-state under its
  stated limits, and refill the deficit from development stock through the
  in-flight #84 discovery trials. The merged #82 incident inventory and #83
  case/grader work left original-contract-remediation and
  default-deny-capability-surface ready and unmeasured; #84 decides what to
  measure and how much of the deficit it can fill. Any residue beyond what
  #84 supplies is handed back to discovery — #85 relaxes no quality gate.
- Downstream consumers of this note: #85 admission matrix, #78 bounded
  cross-case synthesis, #59 submission packaging. #84 is an upstream supplier
  to the deficit, not a consumer of this decision.

## Links

- Batches: #55 (pilot-12 Codex), #73 (Claude Opus 5.5, issue #69), #74/#81
  (discovery-18), pilot-3-ird Codex batch (#62 lineage)
- Analysis: #29 pilot report
  ([pilot-12-codex-report.md](pilot-12-codex-report.md)),
  [claude-opus-5-5-batch.md](../claude-opus-5-5-batch.md),
  [pilot-3-ird-codex-report.md](pilot-3-ird-codex-report.md),
  [discovery-18-report.md](discovery-18-report.md)
- Audits: #79 / [bound-verification-profile-comparison.md](bound-verification-profile-comparison.md),
  #58 / [bound-verification-profile-validation.md](bound-verification-profile-validation.md),
  #77 / [durable-review-state-comparison.md](durable-review-state-comparison.md),
  #76 / [publication-evidence-recovery-audit.md](publication-evidence-recovery-audit.md) (replays done: seq-3 under #103, seq-4 under #109)
- Stock and qualification: #82, #83, #84 (in flight), #85
- Submission: #59, #78
