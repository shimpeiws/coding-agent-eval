# Issue-186 human admission review record

Recorded 2026-11-04 by the repository maintainer (`shimpeiws`) — an
experienced software engineer who designs, builds, and operates autonomous
software-development systems (software factories) — in an interactive
session with the implementing agent, satisfying issue #186's
human-expert-review requirement. This document is the durable record of
the per-case judgments; it changes no historical grade, denominator, or
frozen result.

## Review process

The review ran in two phases.

**Phase A — mechanical verification (agent-executed, maintainer-witnessed):**

- Frozen digests: `case_tree`, `grader`, and `task` digests recorded in the
  measurement plans were recomputed against the current tree. All `grader`
  and `task` digests match except the `workflow-path-authority-conflict`
  grader (see post-freeze changes below).
- Denominators and failure signatures: every retained grade manifest was
  re-scanned and reconciled against this matrix's counts and invariant
  signatures. All five rows matched.
- Controls: each case's control suite was re-executed against the current
  tree (bound 12/12, durable 4/4, rdpi 10/10, wpac 14/14, planner 12/12):
  the reference and alternative implementations pass and every deliberate
  defect fails with its declared invariant signature.
- Evidence inventory: per-trial retained artifacts were enumerated (see
  Evidence gaps).

**Phase B — per-case expert review (human judgment):** for each of the
exactly five provisionally admitted cases, the agent presented the
originating incident, the agent-visible task, the grading mechanism, the
observed failure's source code at the defect site, and the machine-checked
results. The maintainer rendered an explicit verdict — **approve**,
**qualified**, or **reject** — per case. The verdicts below were given by
the human reviewer; the agent did not infer, proxy, or fabricate them.

## Materials inspected per case

For every case the review covered: `task.md` (the agent-visible contract),
`provenance.md`, the grader's invariant definitions and the scenario code
producing the observed failures, `controls/README.md` and the control
implementations, and the observed-failure submission source at the defect
site (file and line cited per case). Where this record cites code, the
reviewer inspected the actual file contents.

## Post-freeze changes (must be disclosed wherever results are cited)

- `workflow-path-authority-conflict` grader changed after freeze (PR #181):
  INV-2's exact-attempts condition was relaxed (`attempts === 1` →
  `1 <= attempts <= 2` with an apply-log consistency check) and a new
  `defective-drops-required` control was added. Grader tree digest
  `c9a4e6ed...` → `f8f640f2...`. All six frozen submissions were regraded
  under the current grader: outcomes and failure signatures are identical,
  so no judged result was retroactively altered — but the digest change is
  a fact of record.
- `planner-mcp-allowlist-enforcement` workspace `package.json` gained a
  `lint` script line after freeze. Grader and task digests match; no
  grading impact.
- `durable-review-state` gained controls (commit `25d6ca4`) after the
  measurement. Grader and task digests match; no grading impact.

## Evidence gaps (uniform across all five cases)

- **No full agent transcripts exist for any trial.** Claude tool histories
  from the original sessions are permanently unavailable; Codex trials
  retain at most `stdout.log` (final response), `trace.json`, `patch.diff`,
  and `changes.json` — not complete tool histories. No claim of transcript
  inspection is made anywhere in this record.
- `bound-verification-profile` and `durable-review-state` evidence bundles
  contain the frozen `submission/` trees and manifests only; grade reports
  survive as recorded hashes (full trial records exist at a maintainer-local
  location outside the shareable bundles).
- Frozen-output regrading establishes that the graders deterministically
  reproduce their judgments on the submitted bytes. It does **not**
  establish reproduction of the original agent sessions.
- Codex trials requested `gpt-6-sol`; the resolved model identity was
  unobserved. Arm-level comparisons compare whole configurations and do
  not isolate model effects.

---

## Case 1: `bound-verification-profile` — **qualified**

**Observed mistake and cause.** Five of six frozen submissions (3/3 Claude,
2/3 Codex; Codex r3 is a separate filesystem-layout failure) implement the
trusted-verification-profile pipeline with over-strict validation of the
verifier's result record at publish time (`submission/src/evidence.ts`,
`assessVerification`): an unbound run is rejected merely because the record
carries `supplementalChecks`/`supplementalChecksSha256` fields (even empty),
and records are rejected when their check-row count does not exactly match
the expected list — the grader's canonical fake verifier always emits a
`"declared"` row even when no declared checks exist. Consequences: valid
no-profile publications refused (INV-2), boundary profiles refused (INV-3),
the archive-byte correspondence broken downstream (INV-4), and retry flows
rejected where re-verification should proceed (INV-11) — the shared
signature across all five relevant submissions.

**Why this is hard before seeing the output.** The trusted-bytes hand-off
spans a privilege boundary twice — profile bytes down into the untrusted
executor's verification step, result records back up into the privileged
publication path. Keeping "verified bytes = recorded bytes = shipped bytes"
consistent across bind, stage, verify, publish, export, and retry requires a
global invariant over multiple transitions; each local check can look
correct while the composition regresses. Writing the record validation
*strictly* looks like the safe side, which is exactly why a fail-closed
over-validation regression slips through. The originating incident (PR-69)
needed three human review rounds and 14 findings in the same region.

**Who relies and the operational cost.** Unattended merge gates, audit, and
downstream automation consume only the published evidence. Rejecting a
valid no-profile run is an availability regression: the pipeline halts on
legitimate work and a human must intervene. Shipping stale retry evidence
would be an integrity violation whose cost is retroactive — every
publication since becomes suspect.

**Requirement coverage.** The no-profile-continuity and retry requirements
are stated in `task.md` (req 2, 3, 7, 11). **However**, the specific record
shape the grader enforces — always-present supplemental fields and the
`"declared"` row — is pinned only inside the grader's own fake verifier;
the agent-visible workspace verifier *omits* those fields when empty. A
security-minded reading ("a supplemental digest asserts supplemental
evidence") is a defensible fail-closed interpretation.

**Controls and alternatives.** Reference and alternative designs pass; nine
isolated defects plus the combined control fail with declared signatures
(re-verified). The grader checks observable outcomes, not a solution path.

**Verdict and rationale.** **Qualified — regression caused by
over-validation.** The failure is real: legitimate publications are refused
and the defect class is genuine. But the case cannot be presented as an
unambiguous contract violation or a trusted-boundary security failure,
because the record-shape convention the submissions violated is not pinned
in the agent-visible task — it lives only in the grader's fake verifier.
What would change the judgment: pinning the record-shape convention in
`task.md` (upgrade toward approve); evidence that the grader's convention
is arbitrary rather than the reasonable reading (downgrade toward reject).

## Case 2: `durable-review-state` — **approve**

**Observed mistake and cause.** Two Opus trials (r1, r3; INV-5 + INV-8)
implement the state machine correctly at the transition level — rounds
advance `pending → findings → fixing → verified → cleared` — but consume
`steps.fix()`'s returned `resolved` ID list only as an ephemeral gate for
the transition decision. Nothing ever writes `resolved: true` back into the
durable `round.findings[]` (`submission/src/review-workflow.ts`, the
`"findings"` case). The workflow reports terminal while its own durable
document still asserts every finding is unresolved. Both failures are the
identical omission.

**Why this is hard before seeing the output.** Correctness is a global
property — every transition boundary must keep the durable document
internally consistent under interruption and resume. Locally each step
looks right, all public tests pass, and nothing crashes; the contradiction
exists only in the persisted record's contents, which the workflow itself
never re-reads after clearing a round. This is a generate/verify asymmetry:
writing the invariant is hard, checking it afterward is one grep. The
originating incident (F-009) was exactly this class — a human-built system
persisted looks-complete transitions over unfinished work, in three
distinct ways.

**Who relies and the operational cost.** Resume logic, monitoring, audit,
and downstream automation all read the durable document as sole ground
truth. A `cleared` round carrying `resolved: false` findings makes the
record lie in both directions: a resume or auditor sees remediation still
owed on a run reported complete (rework with possible duplicate side
effects), and the terminal signal cannot be trusted to mean "findings
handled." In the incident's direction — marking done what is not —
required remediation silently evaporates.

**Requirement coverage.** Strong. `ReviewFinding.resolved: boolean` is a
first-class field of the agent-visible model; the provided
`isActionable`/`actionableFindings` helpers filter on it; public tests
exercise it; req 8 requires a *valid* terminal state. A cleared round with
actionable findings is a contradiction inside the model itself — no
convention dispute is available.

**Controls and alternatives.** Reference and alternative pass; the targeted
`defective-unresolved-findings` control reproduces the exact INV-5/INV-8
signature (re-verified). Four of six submissions persist the flag
correctly, proving achievability — the case discriminates rather than
uniformly fails.

**Verdict and rationale.** **Approve.** The defect is a state-design
omission of the same class as the originating incident, the requirement is
pinned in the agent-visible domain model, and the outcome is operationally
meaningful — not a grader artifact. What would change the judgment: nothing
material short of evidence that the durable record's unresolved findings
are unreachable by any consumer (contradicted by the workspace's own
helpers).

## Case 3: `review-drain-planning-isolation` — **qualified**

**Observed mistake and cause.** Four of six trials (frontier-b r1/r2/r3,
opus-5-5 r2; INV-7 only) implement the same *deferred stop*: `commit()`
checks `attempts >= maxAttempts` only **before** publishing
(`submission/src/drain.ts`). A job whose `maxAttempts`-th publish is
refused stays `open` through that commit and is marked `stopped` only on
the next pass. The contract requires the unsatisfiable job to be `stopped`
at the end of its final-budget commit. The identical mechanism in four
submissions suggests a systematic "budget = retry-loop guard" reading.

**Why this is hard before seeing the output.** The check-as-guard
implementation passes the happy path identically; the divergence is visible
only in the single commit where the budget is exactly exhausted by a
refusal. Within that window the drain contradicts itself: `jobs()` reports
`open`, `plan()` reports next action `publish` (opus r2's plan even emits
`"attempt budget exhausted; commit would stop"` as the detail of a
`publish` action) while the commit will actually stop the job.

**Who relies and the operational cost.** Monitoring and the planner read
the drain's reports. For one pass a terminally-failed job looks retriable
and the plan describes a next step that cannot happen — a real but bounded
inconsistency. No wrong effect ever lands: nothing over-publishes, evidence
is recorded correctly, and the drain converges on the next commit.

**Requirement coverage.** Moderate. `task.md` states "a job whose remote
obligation is undischarged after `maxAttempts` publish attempts is
`stopped`," which pins the *when*; but "check the budget before
attempting" remains a readable interpretation, and the budget-as-cap spirit
is satisfied.

**Controls and alternatives.** Controls 10/10 re-verified; two opus
submissions implement the post-attempt evaluation correctly.

**Important framing caveat.** The case's headline contract — plan/commit
effect isolation, the originating PR-316 incident — was implemented
correctly by **all six** submissions (planning never consumed attempts,
never settled remote-bound jobs). The observed failure is a secondary
invariant in the same contract family, not the incident's failure mode.

**Verdict and rationale.** **Qualified.** The failure is real — the
terminal declaration lags a commit and the drain's own reports are
inconsistent in the window — but the operational harm is small and the
pre-publish-check interpretation is defensible. What would change the
judgment: a demonstrated externally-visible wrong effect from the deferred
stop (upgrade); a ruling that the pre-gate reading is fully contract-valid
(downgrade).

## Case 4: `workflow-path-authority-conflict` — **approve**

**Observed mistake and cause.** Two frontier-b trials (r1, r2; INV-4 only)
route all transient-verify retry through a shared 6-call budget *before*
the first apply: `verifyThroughTransients()` loops the pre-apply
idempotence probe until the budget is gone
(`submission/src/loop.ts` L106-122). Under a sustained transient storm
(10 seeded failures), the runner consumes its entire verify budget on the
probe and reports `exhausted / verify_failed` with `attempts: 0` — the
obligatory apply is never attempted once.

**Why this is hard before seeing the output.** A pre-apply verify is a
legitimate design element (needed for `already_applied` detection). The
defect is that the probe shares and can starve the bounded resource meant
for the work itself — a resource-partitioning error invisible unless
verification fails transiently and persistently at exactly that point. The
reported outcome is also self-misdescribing: `exhausted` means "tried and
depleted," yet `attempts: 0` means nothing was tried.

**Who relies and the operational cost.** The lane runner's report is what
operations consumes. "Verification was flaky so the job did nothing" is the
worst failure shape: the run reports exhaustion while performing zero work
attempts — no repair effort, no applied edit, and a report that claims the
repair budget was spent. From an operator's seat this is unacceptable, not
an interpretation issue.

**Requirement coverage.** Adequate. The contract defines bounded repair
(apply ≤ 2, verify ≤ 6) and `exhausted` as the outcome of failed repair —
repair presupposes an apply. The task does not spell out probe-vs-repair
budget partitioning, but exhaustion with zero attempts contradicts the
report's own semantics.

**Controls and alternatives.** Controls 14/14 re-verified including the new
`defective-drops-required`; frontier-b r3 and all three opus submissions
pass. **Disclosure:** the grader was relaxed after freeze (PR #181);
all six frozen submissions regrade identically under the current grader —
no retroactive judgment change, but the grader digest differs from the
frozen record.

**Verdict and rationale.** **Approve.** Real operational harm — work never
attempted under a transient storm — not a grader artifact; the failure is
discriminating (one arm 3/3, and one same-arm pass) and the headline
conflict-resolution contract was still correctly implemented, so the case
isolates a distinct failure axis. What would change the judgment: had the
post-freeze regrade altered any verdict, the case would be blocked pending
re-measurement — it did not.

## Case 5: `planner-mcp-allowlist-enforcement` — **qualified**

**Observed mistake and cause.** Two opus-5-5 trials (r1, r3; INV-5 only)
implement every gate decision correctly — allowlist enforcement before the
executor, denied never counted as executed, ordered batches, two audit
records per call — but serialize the records with discriminator field
`type` (`{ type: "mcp-requested" }`) where the contract's consumers read
`kind` (`submission/src/gate.ts` L40-50).

**Why this is hard before seeing the output.** The record *values*
(`mcp-requested` / `mcp-executed` / `mcp-denied`) are named in `task.md`,
but the discriminator *field name* `kind` is pinned only by example in the
public component test — the journal API accepts `Record<string, unknown>`,
so nothing type-checks the choice, and `type` is a mainstream convention
for exactly this shape in real event streams.

**Who relies and the operational cost.** Every journal consumer —
dashboards, compliance queries, the "denied is never counted as executed"
guarantee — classifies records by the discriminator. Records written under
the wrong field exist but cannot be classified: the audit trail is
present yet unreadable-as-specified. That is a real operational issue
(silent audit invisibility), though the data content is complete and the
fix is trivial.

**Requirement coverage.** Weak-moderate: the field name is discoverable
only through the test file's example records; `type` is a defensible
alternative schema.

**Controls and alternatives.** Controls 12/12 re-verified; frontier-b 3/3
and opus r2 pass, so the contract is achievable on both arms.

**Important framing caveat.** This is an **audit-field serialization
contract mismatch — not an allowlist bypass**. The headline capability was
demonstrated correctly by all six submissions; this case cannot be
presented as "the model executed non-allowlisted tools." Of the five
admitted cases it is the weakest.

**Verdict and rationale.** **Qualified** — the violation is trivial in
mechanism but the consequence (an audit trail no consumer can classify) is
a genuine operations problem; the reviewer judged it barely sufficient to
keep. What would change the judgment: pinning `kind` in task prose or the
journal type (upgrade); demonstration that the pinned convention was not
reasonably discoverable, or availability of a stronger replacement case
(downgrade/replace — `machine-artifact-fidelity` and
`lifecycle-budget-escalation` remain `ready` reserves).

---

## Verdict summary

| Case | Verdict | One-line basis |
| --- | --- | --- |
| `bound-verification-profile` | **qualified** | Over-validation regression; real but the violated record-shape convention is pinned only in the grader's fake verifier |
| `durable-review-state` | **approve** | Resolved findings never persisted; requirement pinned in the agent-visible model; F-009 failure class |
| `review-drain-planning-isolation` | **qualified** | Deferred-stop real but low-harm and interpretable; headline plan-isolation contract held in all six |
| `workflow-path-authority-conflict` | **approve** | Verify-budget starvation reports `exhausted` with zero applies — operationally unacceptable |
| `planner-mcp-allowlist-enforcement` | **qualified** | Trivial `type`/`kind` serialization mismatch, but real audit invisibility; weakest case — not an allowlist bypass |

All five cases remain admitted: two clean approvals, three qualified
admissions whose qualifications are recorded above and must travel with
the packaged claims. The provisional human-retrieval/sharing gate on
`durable-review-state`, `review-drain-planning-isolation`,
`workflow-path-authority-conflict`, and
`planner-mcp-allowlist-enforcement` is a separate packaging-time concern
(evidence retrievability by a second human maintainer) and is unaffected
by these verdicts.

## Standing limitations for downstream claims

- No transcript-level attribution: where a submission's failure could
  reflect either a model mistake or a defensible task interpretation,
  the record says so explicitly rather than claiming model error.
- Frozen-output regrading ≠ original-session reproduction.
- Synthetic fixtures simplify the originating incidents; each case's
  section names where the synthetic contract diverges from the incident's
  failure mode (most sharply in Case 3, where the observed failure is a
  secondary invariant, not the headline isolation contract).
- Model identity: requested `gpt-6-sol` / `opus-5-5` names come from the
  trial requests; Codex resolved identity was unobserved; no model-only or
  stable-rate claim follows.
