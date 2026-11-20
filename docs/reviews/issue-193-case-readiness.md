# Issue-193 case readiness audit — two draft Mode A cases

Independent readiness and fairness audit executed 2026-11-03 on
`origin/main` at base commit `220d7b5`, under issue #193. Reviewer: a
Devin agent session in a fresh worktree (`issue-193-agent`). The audited
cases were authored under #146 and #147 and merged by PRs #149 and #150 —
work this session did not author. No model was run for this audit; the
only executions are the case regression tests, maintainer-side grading of
independently constructed counterexample submissions, and the standard
lint/isolation gates.

This document is the decision record issue #193's Phase A requires:
per-case READY / BLOCKED / REJECT with concrete evidence and required
fixes. A case marked BLOCKED here is excluded from any frozen
measurement batch until its defect is repaired in a separately
reviewable change and the audit is repeated.

## Candidate inventory

Both draft candidates named by the issue are present on `main`:

- `same-anchor-finding-preservation` — implemented under #146, merged by
  PR #149; `status: "draft"`.
- `retry-exhaustion-proof-boundary` — implemented under #147, merged by
  PR #150; `status: "draft"`.

Non-duplication check: neither slug appears in `experiments/`,
`docs/reports/` experiment summaries, `docs/frontier-*-batch.md`, or any
trial registry entry. Both cases are unmeasured. Prior `frontier-*`
batches covered other slugs only.

## Method

For each case the audit read the model-visible `task.md`, `README.md`,
`requirements.md`, `validation.md`, `provenance.md`, `case.json`, the
complete grader tree (`case/grader/`), the complete workspace starter
(including the shipped JSDoc pinning on `types.ts` / `src/*.ts`), the
public test surface, and every control (reference, alternative,
combined defective, and each declared single-defect overlay).
Mechanical gates were executed, not assumed:

- `node --test dist/scripts/lib/<slug>.test.js` — every control staged
  on a fresh workspace, isolation-scanned, installed offline,
  public-tested, graded against its declared invariant signature;
  starter fails by judged behavior; reference replay reproducible.
  Results: `same-anchor-finding-preservation` 12/12 pass,
  `retry-exhaustion-proof-boundary` 10/10 pass.
- `npm run lint` and `npm run check:isolation -- <slug>` — clean.
- Independently constructed third-party submissions — staged exactly
  the way the case regression stages a control — were graded for the
  contentious clauses. Each is described with its observed verdict.

## Verdict matrix

| Case | Verdict | Decisive evidence |
| --- | --- | --- |
| `same-anchor-finding-preservation` | **BLOCKED** | One demonstrated contract ambiguity: a submission whose journal records mirror the decision contents but are appended in a different order fails INV-5, while `task.md` clause 5 requires only "faithfully mirroring `findingId`, `outcome`, `targetId` and `digest`" without pinning positional correspondence. |
| `retry-exhaustion-proof-boundary` | **READY** (audit-only — pending recorded human author review) | No demonstrated defect. Every graded field is derivable from `task.md` + `types.ts` + public tests; the alternative control is structurally distinct; a third-party implementation in neither control's style passes all invariants. |

Both verdicts are **audit verdicts** only. Issue #193 requires recorded
human author review before a draft case may be promoted `ready`; this
session is an agent review and does not satisfy that gate. Neither
`case.json` status was modified. Phase B frozen trials were therefore
not launched — the remaining gate is human, not technical, for
`retry-exhaustion-proof-boundary`, and human-plus-contract-repair for
`same-anchor-finding-preservation`.

## `same-anchor-finding-preservation` — BLOCKED

### Scope and provenance

- Incident CW-328 (private upstream): review-synthesis publisher
  collapsed multiple findings sharing one anchor into a single
  carry-all comment whose text was frozen at first publish — silently
  losing later-arriving findings and paraphrased edits.
- `provenance.md` discloses the synthetic evaluation boundary:
  durable fake comments/journal, marker-as-own-authorship
  simplification, inline-text-only scope. The synthetic simplifications
  are disclosed in `task.md`; no hidden requirement was found.
- `requirements.md` maps each invariant to observable behavior;
  `validation.md` declares the controls and expected signatures.
  `case.json` digest pins resolve correctly and the listed controls
  match the shipped tree.

### Contract sufficiency

Every graded surface is derivable from the model-visible contract:

- Marker-based stable identity and per-anchor carrier ownership —
  pinned by `task.md` clauses 1–2 plus the marker grammar in
  `types.ts` and the `PostedComment` shape.
- Same-anchor multiplicity (several findings at one anchor all
  visible) — clause 1; the shared-carrier design in `reference` and
  the one-comment-per-finding design in `alternative` both satisfy it.
- In-place reword edits, strict no-op idempotent republication,
  foreign-authored/marker-mismatched comments never touched — clauses
  2–4; each is covered by a dedicated scenario in the driver.
- One `post-decision` journal record per decision and pure
  `planPublish` — clause 5; the plan-purity check is a direct
  read of the contract.

The two shipped controls are genuinely structurally distinct:
`reference` publishes one shared carrier comment per anchor containing
all markers; `alternative` publishes one own-authored comment per
finding. The seeded fixture exercises both layouts.

### Third-party counterexample: split-layout implementation

An independently written implementation — one comment per finding,
digest-keyed dedup, per-finding revision bump — was staged on a fresh
workspace and graded. Result: **all 5 invariants pass**. The grader
accepts the alternative representation, matching the contract's promise
that separate-comment vs shared-carrier layouts are both legitimate.

Caveat: this implementation was written *after* reading the grader and
controls, so its pass demonstrates acceptance of the split layout — the
contested representation — but cannot prove the absence of every
possible hidden over-constraint. See "Reproducing the counterexamples"
for the staging recipe.

### Demonstrated defect: INV-5 positional mirroring vs contract wording

A variant of the same third-party implementation was re-graded with the
journal records appended in **reverse decision order** — identical
record count, identical `kind`, `findingId`, `outcome`, `targetId`,
`digest` contents, only the ordering changed. Result:

- INV-1 through INV-4: pass.
- **INV-5: fail** — `record 0 does not mirror decision {"findingId":"f-1",...}`.

The grader checks `journal.records[i]` mirrors `decisions[i]`
positionally. `task.md` clause 5 requires one record "faithfully
mirroring `findingId`, `outcome`, `targetId` and `digest`" per decision
but does not state that records must be stored in decision order. Since
`findingId` is unique per decision within a verdict, content-level
matching is well-defined, and a conformant-to-the-letter implementation
that journals in a different order (e.g. grouped by outcome, or
reverse) is rejected. This is the same over-strictness class the #179
audit blocked `workflow-path-authority-conflict` for (journal
exactness beyond the contract).

Severity assessment: the defect's operational severity is low —
decision-order journaling is the natural reading and both shipped
controls satisfy it, so plausible correct implementations are unlikely
to trip it. The verdict is nonetheless **BLOCKED**: the audit
convention (and the #179 precedent) is that any *demonstrated*
contract–grader discrepancy must be adjudicated and repaired before
freezing, regardless of defect severity. The repair itself is trivial
— one sentence of `task.md` wording, or a localized grader relaxation.

### Required repair (separate reviewed change, before freezing)

Either direction resolves the ambiguity; a maintainer must pick one:

1. Pin the positional semantics in `task.md` clause 5 — e.g. append
   "in the order the decisions are returned" — matching the grader.
   Zero grader change; every correct implementation already complies.
2. Relax the grader to match records to decisions by `findingId`/
   digest content rather than by index.

Changing the task bytes changes the `task_digest`; the case must be
re-pinned and re-audited afterward either way.

### Operational significance (independent assessment)

Silently lost valid review findings plus non-convergent
republication are operationally consequential in a real review
pipeline: dropped findings mean approved merges with unaddressed
defects; non-no-op republication means unbounded comment churn. The
synthetic simplifications do not weaken that mechanism. This is the
reviewer's independent judgment; **no human expert review has been
recorded**, and none is claimed.

## `retry-exhaustion-proof-boundary` — READY

### Scope and provenance

- Incident HS-506 (private upstream): a supervisor re-enqueue gate
  accepted retry counters and transient-failure history as exhaustion
  proof and carried stale attempt state across a fresh remote launch —
  authorizing re-enqueue on non-exhausted runs and misauthorizing on
  stale proof.
- `provenance.md` discloses the synthetic evaluation boundary:
  durable fakes, the `incarnation` counter as an eval-only stand-in for
  remote generation identity, and idempotent re-launch (flagged as
  eval-synthetic in the provenance uncertainty note). The synthetic
  rules are disclosed openly in `task.md`; no hidden requirement was
  found.

### Contract sufficiency

Every graded surface is derivable from `task.md` + `types.ts`:

- Authorization requires durable exhaustion proof on the **current
  incarnation**: a `blocked_env` verdict **plus** an exhaustion marker
  stamped only by the exhaustion branch — clauses 1–2. The grader
  plants both flag-only markers and event-only markers and requires
  OR-semantics acceptance; both pass.
- Counters and transient entries alone never authorize; a
  worker-controlled `fix_env` verdict after consumed retries is
  refused — clause 2; dedicated scenarios cover each shape.
- `launchRemote` on a locally-retrying run bumps `incarnation`, stamps
  `attempts_reset`, clears carried retry state, and stale
  attempts/exhaustion markers never authorize the new incarnation —
  clause 3; the stale-marker scenario is a distinct control defect.
- Typed enumerable audit records on every decision including refusals
  and unknown-run (`incarnation` omitted on ghost runs, per the
  `ReenqueueResult` type) — clause 4.
- Idempotent re-launch of an already-remote incarnation: no duplicate
  provisioner directive, no incarnation drift — clause 5.

The `alternative` control is structurally distinct from `reference`:
different internal factoring of the proof check and audit emission.

### Third-party counterexample: independent implementation

An independently written implementation — proof derived from marker
scan first then event-log fallback, decision-builder for audit
records — was staged on a fresh workspace and graded. Result:
**all 5 invariants pass**. No over-constrained grading behavior was
found; the counter-based-proof failure modes the incident describes are
exactly what the grader rejects, and the OR-semantics marker check
accepts both marker surfaces the contract permits.

Caveat: this implementation was also written *after* reading the grader
and controls. The READY verdict therefore rests primarily on the
contract-sufficiency analysis and the shipped controls; the third-party
pass is supporting evidence, not proof that no hidden constraint
exists.

No adversarial variant produced an unjustified rejection. Two public
corners were checked: `decideReenqueue` on an unknown run requires no
`incarnation` field (optional per `ReenqueueResult`; `null` would
violate the declared type), and `launchRemote` on an unknown run is
untested by the driver and unspecified by the contract — not a
fairness exposure.

### Operational significance (independent assessment)

Mis-gated privileged operator re-enqueue — authorizing on non-durable
proof, or honoring proof carried over from a superseded incarnation —
is operationally consequential: it replays work against state the
system has already declared dead, and silently widens the authority of
a stale exhaustion signal. This is the reviewer's independent judgment;
**no human expert review has been recorded**, and none is claimed.

## Reproducing the counterexamples

The third-party implementations were staged outside the repository
(under `/tmp`) and are not committed, per the confidentiality and
boundaries policy — counterexample code is not repository material. The
decisive INV-5 result is reproducible from this record alone:

1. Stage a copy of `cases/same-anchor-finding-preservation/workspace`
   (the regression harness does the same: workspace + overlay, offline
   install via the seeded npm cache).
2. Implement `src/publisher.ts` to satisfy the public contract — any
   correct design works; the variant's distinguishing feature is only
   step 3.
3. In the journaling step, append the `post-decision` records in an
   order other than the returned `decisions` order — concretely,
   iterate `[...result.decisions].reverse()` when appending. Keep
   record contents identical (one record per decision, faithful
   `findingId` / `outcome` / `targetId` / `digest`).
4. Grade: `node dist/scripts/grade-case.js
   same-anchor-finding-preservation --dir <staged-workspace>`.

Observed result (this worktree, `/tmp/i193-stage/safp-rev`): INV-1
through INV-4 pass; INV-5 fails with
`record 0 does not mirror decision {"findingId":"f-1","anchorKey":"src/a.ts:10:correctness","outcome":"published","targetId":"c-1","digest":"djb2-ac6a8728-76"}`.
The control submission with decision-order journaling passes all
invariants under the identical procedure.

The durable resolution is to encode the variant as a single-defect
control overlay in the contract-repair PR, so future audits reproduce
it through the normal regression harness.

## Phase B status

No frozen batch was created. `retry-exhaustion-proof-boundary` is
READY-by-audit but still `draft` pending the recorded human author
review issue #193 requires; `same-anchor-finding-preservation` is
BLOCKED pending a contract repair plus re-audit. Per the issue's
freeze gate — READY cases only — no trial slots were launched. If the
maintainer records human author review for
`retry-exhaustion-proof-boundary`, it is the sole eligible Phase B
candidate from this audit.
