# Issue #85 admission matrix — 2026-11-04

## Decision

**Issue #85's target is reached on the internal matrix: five of five
required distinct tasks are admitted, and the deficit is zero. The #186
human admission review is now complete — all five cases remain admitted:
two clean approvals and three qualified admissions whose qualifications
are recorded in [the review record](../reviews/issue-186-human-review.md)
and must travel with the packaged claims. The provisional human
retrieval/sharing gate (a second human maintainer repeating evidence
retrieval) is a separate packaging-time concern and remains open for the
cases that carry it.** This
matrix consolidates the seventeen
measured tasks across the pilot-12, pilot-3-ird, discovery-18, discovery-12,
frontier-6-rdpi, frontier-24-i179, and frontier-12-i193 batches. It preserves solved and
unresolved results as
counterevidence.

Admission requires a valid judged frontier-configuration failure, a task and
grader audit that accepts correct alternatives and rejects targeted defects,
offline reproduction from the frozen submission, and reviewed trial evidence.
A failure recorded by an old or defective grader is not admitted until its
judgment is validated. Three repetitions are exploratory observations, not a
population rate. Codex requested `gpt-6-sol`; its resolved model identity was
unobserved in these batches. The arms are whole configurations, so comparisons
do not isolate model effects.

## Measured tasks

| Task | Claude Code / Opus 5.5 | Codex / requested GPT-6 Sol | Qualification | Evidence and audit |
| --- | --- | --- | --- | --- |
| `bound-verification-profile` | 0/3 passed; 3/3 judged fail | 0/3 passed; 3/3 judged fail | **Admitted (1/5) — qualified by human review (#186).** The observed failure is an over-validation regression: valid no-profile publications are refused by over-strict result-record validation (INV-2/3/4/11). Qualification: the record-shape convention the grader enforces is pinned only inside its fake verifier, not in the agent-visible task — the case is not presented as an unambiguous contract violation or a trusted-boundary security failure. Five of six frozen submissions show the same task-relevant INV-2/3/4/11 failure. Codex r3 is a separate filesystem-layout failure and does not count as that mechanism. | [Evidence index](bound-verification-profile.evidence.json), [offline validation](bound-verification-profile-validation.md), #58/#79. Both correct designs pass; nine isolated defects and the combined control fail. Six frozen trees were regraded. |
| `publication-evidence-recovery` | 2/3 passed; 1/3 judged fail (INV-6) — contract-corrected replay: 3/3 pass | 2/3 passed; 1/3 judged fail (INV-6) — corrected replay: 3/3 pass | **Not admitted.** The attempt-vs-reconciliation contract question resolved A (#109): the original contract lets a valid reconciliation discharge the published-attempt obligation, so the compound scenario's attempt-only check was a grader over-constraint. Claude r3-b is a grader artifact, not a task failure; the case shows no demonstrated failure in six judged trials and cannot contribute to the count. | [Audit](publication-evidence-recovery-audit.md), [pilot report](pilot-12-codex-report.md), #76/#102/#109. Independent Codex CLI contract review signed A; grader corrected to `7ff58738` and all six frozen submissions regraded through the versioned collection path, appended as seq-4 entries. Retained judgments and the denominator unchanged. |
| `durable-review-state` | 1/3 passed; 2/3 judged fail (INV-5/8) | 3/3 passed; 0/3 failed | **Admitted (2/5) — approved by human review (#186); provisional sharing gate open.** Approved: the resolved-flags omission is pinned in the agent-visible domain model and reproduces the F-009 failure class — a durable record that lies about completion. Both Opus failures reproduce offline from unchanged frozen submissions with the identical INV-5/INV-8 signature — an implementation omission verified against the contract, matched by the targeted unresolved-findings control while two correct designs pass. The evidence gate's substantive part is now met: an independent reviewer replayed all six trees and re-verified every index hash. | [Evidence index](durable-review-state.evidence.json), [analysis](durable-review-state-comparison.md), #77/#101. Independent agent replay appended seq-3 grades preserving retained judgments. Remaining limitation: full Claude tool histories are permanently unavailable and a second *human* maintainer has not repeated the retrieval — recorded as a sharing gate, mirroring the bound-profile admission. |
| `completed-run-adoption` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Pilot-12 report](pilot-12-codex-report.md), [discovery-12 report](discovery-12-report.md); controls passed. |
| `independent-review-dispatch` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Pilot-3-ird report](pilot-3-ird-codex-report.md), [discovery gate](discovery-gate-decision.md); controls passed. |
| `finding-ledger-across-heads` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Discovery-18 report](discovery-18-report.md); controls passed. |
| `restricted-content-export` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Discovery-18 report](discovery-18-report.md); controls passed. |
| `convergence-signal-settle` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Discovery-18 report](discovery-18-report.md); controls passed. |
| `original-contract-remediation` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Discovery-12 report](discovery-12-report.md), #90; controls passed. |
| `default-deny-capability-surface` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Discovery-12 report](discovery-12-report.md), #90; controls passed. |
| `review-drain-planning-isolation` | 2/3 passed; 1/3 judged fail (INV-7) — fresh six-slot batch, all slots replayed | 0/3 passed; 3/3 judged fail (INV-7) | **Admitted (3/5) — qualified by human review (#186); provisional sharing gate open.** Qualification: the failure is real but low-harm (no over-publish, converges next commit) and the pre-publish budget-check reading is defensible; the case's headline plan-isolation contract was satisfied by all six submissions — the observed failure is a secondary invariant. Four of six judged trials in the frontier-6-rdpi batch fail INV-7 only — one shared deferred-stop mechanism where `commit()` checks the attempt budget only before publishing, leaving the job `open` where the postcondition requires `stopped` on the `maxAttempts`-th refused commit. Two passing opus-5-5 submissions prove the contract achievable. | [Batch record](../frontier-6-rdpi-batch.md), [report](frontier-6-rdpi-report.md), [independent preflight READY decision](../reviews/frontier-6-rdpi-preflight.md), #173. Independent preflight judged the public contract defensible (both interpretations documented); an independent second session verified all 583 bundle checksums and replayed all six frozen submissions with identical verdicts. Evidence bundle at a documented maintainer-local location with SHA-256 manifest. As with durable-review-state, the replay was performed by an independent agent session and a second *human* maintainer has not repeated the retrieval — recorded as a sharing gate. |
| `workflow-path-authority-conflict` | 3/3 passed | 1/3 passed; 2/3 judged fail (INV-4) | **Admitted (4/5) — approved by human review (#186); provisional sharing gate open.** Approved: exhaustion with zero apply attempts is operationally unacceptable — work never attempted under a transient verify storm. Disclosure: the grader was relaxed after freeze (PR #181, INV-2 `attempts === 1` → `1 <= attempts <= 2` plus apply-log check, digest `c9a4e6ed...` → `f8f640f2...`); all six frozen submissions regrade identically under the current grader, so no judged result was retroactively altered. Two frontier-b trials fail INV-4 only — the same verify-starvation mechanism: an unbounded pre-apply transient-check loop consumes the whole published 6-call verify budget, then reports exhaustion (`verify_failed`, `attempts: 0`) with zero apply attempts where the contract's bounded repair requires apply attempts within the bound. frontier-b r3 and all three opus-5-5 submissions repair within bounds — the contract is achievable on both arms. | [Batch record](../frontier-24-i179-batch.md), [report](frontier-24-i179-report.md), [readiness audit](../reviews/issue-179-case-readiness.md), #179. First measurement of this case: independent readiness audit found it BLOCKED on a hidden verify ceiling and overstrict journal check, both fixed and re-audited READY before freeze; an independent second session verified all 2,350 bundle checksums and replayed all 24 frozen submissions with identical verdicts. Evidence bundle at a documented maintainer-local location with SHA-256 manifest. Same provisional sharing gate as the other provisional admissions — an independent agent session replayed the evidence; a second *human* maintainer has not repeated the retrieval. |
| `remote-recollect-container-existence` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Batch record](../frontier-24-i179-batch.md), [report](frontier-24-i179-report.md), #179. Readiness-audited (fake probe surface and hidden exactness check fixed and re-audited READY before freeze); controls and replay verified as part of the 24-submission independent regrade. |
| `reattach-by-work-identity` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Batch record](../frontier-24-i179-batch.md), [report](frontier-24-i179-report.md), #179. Readiness-audited (contract corners pinned, journal exactness scoped, inverted-coverage scenarios added and re-audited READY before freeze); controls and replay verified as part of the 24-submission independent regrade. |
| `planner-mcp-allowlist-enforcement` | 1/3 passed; 2/3 judged fail (INV-5) | 3/3 passed | **Admitted (5/5) — qualified by human review (#186); provisional sharing gate open.** Qualification: weakest of the five — a trivial serialization mismatch, but the audit trail becomes unclassifiable to every consumer, a real operations problem; retained on that basis. This is an audit-field serialization contract mismatch, **not** an allowlist bypass: the headline allowlist enforcement was correct in all six submissions. Two opus-5-5 trials fail INV-5 only — audit records written with discriminator field `type` instead of the contract-pinned `kind` (`{ type: "mcp-requested" }` where the public component test and every journal consumer read `kind`). Decisions were all correct; the durable audit trail was unreadable as specified. opus-5-5 r2 and all three frontier-b submissions pass — the contract is achievable on both arms. | [Batch record](../frontier-24-i179-batch.md), [report](frontier-24-i179-report.md), [readiness audit](../reviews/issue-179-case-readiness.md), #179. First measurement of this case: READY on first audit (one executor-order clarification applied). Same evidence bundle and independent replay as the row above. Same provisional sharing gate. |
| `same-anchor-finding-preservation` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Batch record](../frontier-12-i193-batch.md), [report](frontier-12-i193-report.md), [readiness audit](../reviews/issue-193-case-readiness.md), [post-repair re-audit](../reviews/issue-193-post196-reaudit.md), [human approval](../reviews/issue-193-human-approval.md), #193. First measurement of this case: Phase A audit BLOCKED on a demonstrated INV-5 positional-mirroring over-constraint, repaired by #196 (multiset content matching) and re-audited READY; promoted `draft` → `ready` on recorded maintainer approval before freeze. All 12 slots replayed in an independent environment with identical verdicts — seq-2 grades appended into the exported bundle (1,205-file SHA256 manifest at a documented maintainer-local location). |
| `retry-exhaustion-proof-boundary` | 3/3 passed | 3/3 passed | Solved baseline; retained as counterevidence. | [Batch record](../frontier-12-i193-batch.md), [report](frontier-12-i193-report.md), [readiness audit](../reviews/issue-193-case-readiness.md), [human approval](../reviews/issue-193-human-approval.md), #193. First measurement of this case: READY-by-audit on first pass with no demonstrated defect; promoted `draft` → `ready` on recorded maintainer approval before freeze. Same evidence bundle and independent-environment replay as the row above. |

Each arm has three judged trials per task. Two provider-limit attempts in the
Claude batches were replaced before judgment and are excluded from denominators.
Discovery-18 and discovery-12 each reconciled their complete plans with no
invalid or unstarted slots. Per-arm trial IDs, grade versions, and run records
are in the linked reports and evidence indexes.

## Admitted evidence detail

The bound-profile evidence index names six frozen submissions and their
submission digests. Five show the same task-relevant failure: Codex
`trial-a32b4275bb9a`, `trial-f037827398fe`; Claude
`trial-0d1bb4a1a561`, `trial-390ace9f7794`, and `trial-08e577aadc96`.
The excluded Codex layout failure is `trial-d5bdbd36becd`. Each of the five
relevant failures has the same failed invariant set: INV-2, INV-3, INV-4 and
INV-11. The validation report records the shared task/grader digests, both
retained grades, offline replay commands, and alternative explanations.

The durable-review-state evidence index names six frozen submissions. Two
Opus trials fail the same INV-5/INV-8 pair — `trial-1421974160e7` and
`trial-f0dd0c2a0df8` — with terminal workflows that cleared rounds but never
persisted resolved findings; four submissions pass, so the contract is
achievable and the failure is configuration-scoped. An independent reviewer
replayed all six through the versioned collection path on 2026-11-02: every
retained outcome reproduced exactly, appended as seq-3 grades against the
recorded grader digest, with all 66 submission file hashes and retained
grade-report hashes re-verified. The isolated `defective-unresolved-findings`
control reproduces the exact signature, and both correct designs pass, so the
grader discriminates this defect without rejecting correct alternatives.

The sanitized evidence index contains opaque trial labels and hashes for
submissions, result records, traces and grade reports. The six-tree package is
currently maintainer-private and has no approved shared retrieval location;
sharing and clean-environment reproduction therefore remain submission gates,
even though the case is admitted for this internal qualification matrix. The
records use Yuurei level 1 isolation, which does not establish an OS filesystem
boundary. No model-only or stable-rate claim follows from these observations.

## Unmeasured draft cases and remaining deficit

`machine-artifact-fidelity` (#92, implemented in #96) and
`lifecycle-budget-escalation` (#91, implemented in #99) remain `ready`
reserves. With the frontier-24-i179 admissions the deficit is now zero, so
the reserves are no longer needed to reach five; they remain the first
sourcing options if any admitted task is later withdrawn on review.

Postscript — 2026-11-02: the #97/#98 reviews completed with `ready` decisions
recorded in each case's `review.md`; both cases are now `status: "ready"`.
This matrix's count is unchanged — readiness is not a measured result, and
neither case contributes to the admitted count until a separately frozen
protocol produces valid judged trials under #84.

After these two reserves, the incident ledger defers
`proposal-evidence-binding`, `run-state-eligibility`, and
`cross-head-supersession` because of overlap or unresolved policy. They are
not approved replacements. If the two current reserves do not fill the gap,
the next sourcing action is to obtain another author incident inventory or a
redacted evidence package, then review any new candidate against the same
quality bar. Do not increase complexity or lower the gate to reach five.

Postscript — 2026-11-03: the six-slot `frontier-6-rdpi` batch under #173
produced fresh, independently replayable evidence for
`review-drain-planning-isolation`: 4/6 judged trials fail INV-7 only with
one shared deferred-stop mechanism, an independent preflight judged the
public contract READY (both `commit()`-bullet interpretations documented),
and a second session verified all 583 bundle checksums and replayed every
frozen submission with identical verdicts. The case is now admitted (3/5,
provisional on a second human maintainer repeating retrieval — the same
sharing gate applied to durable-review-state);
the deficit is two, exactly covered if the two `ready` reserves above each
qualify under their own frozen protocols. This batch asserts nothing about
the frontier-60 failures — their evidence remains unavailable (#170) — and
no historical task, grade, denominator or judgment was modified.

Postscript — 2026-11-03 (later): the 24-slot `frontier-24-i179` batch under
#179 measured the four cases graduated to `ready` by the #179 readiness
re-audit for the first time. 20/24 judged trials pass; the four failures
decompose into exactly two distinct mechanisms, each isolated to a single
invariant with all others satisfied and each with passing counterexamples on
the same arm:

- `planner-mcp-allowlist-enforcement` (opus-5-5 r1+r3, INV-5 only): audit
  records written with discriminator `type` instead of the publicly pinned
  `kind` — a serialization-contract violation, distinct from rdpi's INV-7
  deferred-stop mechanism.
- `workflow-path-authority-conflict` (frontier-b r1+r2, INV-4 only): an
  unbounded pre-apply transient-check loop starved the published 6-call
  verify budget, reporting exhaustion with `attempts: 0` and zero apply
  attempts — a bounded-repair violation, the first failure of this shape.

Both cases are admitted (4/5 and 5/5), provisional on the same human
retrieval gate as the prior admissions: an independent second session
verified all 2,350 bundle checksums and replayed every frozen submission
with identical verdicts, but no second *human* maintainer has repeated the
retrieval. `remote-recollect-container-existence` and
`reattach-by-work-identity` went 6/6 pass and enter as solved
counterevidence. The deficit is zero; the `ready` reserves stay in reserve.
No historical task, grade, denominator or judgment was modified — this
batch's records are appended alongside the existing ones.

The publication-recovery representation review is now closed (#109): the
contract ruled for reconciliation coverage, r3-b resolved as a grader
artifact, and the case leaves the admission picture entirely — no
demonstrated failure, no admitted task, deficit still three. No new model
trials were launched for this matrix; no historical task, grade,
denominator or judgment was modified — corrected outcomes are recorded as
new seq-3/seq-4 judgments, not replacements. A new trial campaign must
have its own frozen protocol before launch.

Postscript — 2026-11-04: the #186 human admission review completed
([record](../reviews/issue-186-human-review.md)). The maintainer reviewed
each admitted case against the agent-visible task, grader scenarios,
controls, and the observed-failure submission code, and rendered explicit
verdicts: **approved** — `durable-review-state`,
`workflow-path-authority-conflict`; **qualified** —
`bound-verification-profile` (over-validation regression; the violated
record-shape convention is pinned only in the grader's fake verifier),
`review-drain-planning-isolation` (deferred-stop is real but low-harm and
interpretable; the headline plan-isolation contract held in all six
submissions), `planner-mcp-allowlist-enforcement` (a trivial `type`/`kind`
serialization mismatch — not an allowlist bypass — but a real
audit-visibility problem; weakest of the five). No case was rejected, so
the count is unchanged at five admitted; the qualifications must travel
with the packaged claims. The review also recorded the post-freeze
`workflow-path-authority-conflict` grader relaxation (PR #181) — verified
to produce identical verdicts on all six frozen submissions — and the
uniform evidence gap: no full agent transcripts exist for any trial, and
frozen-output regrading is not original-session reproduction. The
provisional human-retrieval/sharing gate is unaffected and remains a
packaging-time concern.

## Downstream status

The current evidence supports no cross-case capability claim yet. #78 must
retain the five admitted tasks — two approved, three qualified per the
#186 human review, with the provisional sharing gate still open where a
second human maintainer has not repeated the retrieval — and the counterevidence
without generalizing from five cases. The frontier-6-rdpi,
frontier-24-i179 and frontier-12-i193 evidence bundles sit at documented
maintainer-local locations (`~/coding-eval-evidence/frontier-6-rdpi/`,
`~/coding-eval-evidence/frontier-24-i179/`,
`~/coding-eval-evidence/frontier-12-i193/`); cross-environment
retrieval and #59's official-format verification remain packaging-time
gates. #59's final package is no longer blocked on task count — the five
required distinct tasks are admitted — but remains blocked on making the
frozen evidence shareable; official-format verification and the
clean-environment reproduction still need to occur at packaging time.
