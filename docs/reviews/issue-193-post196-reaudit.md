# Issue-193 post-#196 re-audit — both cases READY-by-audit, human gate open

Independent re-audit executed 2026-11-03 on `origin/main` at base
commit `268ed85` (the merge of grader-repair PR #196), under the
reopened phase of issue #193. Reviewer: a Devin agent session in
worktree `issue-193-agent`, continuing from the merged Phase A audit
recorded in `docs/reviews/issue-193-case-readiness.md`. No model was
run; the only executions are the case regressions, maintainer-side
re-grading of the previously constructed counterexample submissions,
and the standard lint/isolation gates.

This document supersedes the verdict matrix of the pre-#196 audit for
`same-anchor-finding-preservation` only; it does not alter the earlier
record. Per the reopened issue, this re-audit verifies the repair and
re-states what still gates Phase B.

## Non-duplication recheck (post-#196 inventory)

All eleven experiment configs under `experiments/` were re-enumerated
(`claude-opus-5-5`, `discovery-12`, `discovery-18`, `frontier-18`,
`frontier-24`, `frontier-24-i179`, `frontier-6-rdpi`, `frontier-60`,
`pilot-12-codex`, `pilot-24`, `pilot-3-ird-codex`) plus `docs/reports/`,
`docs/frontier-*-batch.md`, and trial registries: neither
`same-anchor-finding-preservation` nor `retry-exhaustion-proof-boundary`
appears in any plan, config, or result. Both cases remain unmeasured.

## `same-anchor-finding-preservation` — READY (audit-only)

The pre-#196 audit BLOCKED this case on a demonstrated contract
ambiguity: the INV-5 oracle required positional correspondence between
`journal.records[i]` and `decisions[i]` while `task.md` clause 5 pins
only faithful field mirroring. PR #196 (issue #195) chose the
recorded repair direction — **relax the grader to multiset matching** —
rather than pin positional wording.

### Repair verification

- Grader diff (`grader/src/index.ts`, `journalFaithful`): positional
  comparison replaced with one-to-one consumption — each decision must
  match one distinct unused record on `kind`, `findingId`, `outcome`,
  `targetId`, `digest`; equal cardinality is still enforced. Missing,
  extra, duplicate-substitution, and field-mismatched records all fail;
  append order is no longer constrained. INV-1..INV-4 and the
  plan-purity check are untouched.
- The *same submission bytes* that demonstrated the defect — the
  reversed-journal variant constructed for the pre-#196 audit, held in
  the uncommitted temporary staging area as `safp-rev` — were
  re-graded unchanged: previously INV-5-only fail, now **5/5 pass**.
  The repair resolves the demonstrated discrepancy, not just similar
  inputs.
- The split-layout third-party implementation (staging name `safp`)
  still passes **5/5**.
- Spot-graded `controls/defective-journal-missing`: fails **INV-5
  alone** (`journal records 2, expected 3`), confirming the oracle
  still rejects under-journaling.
- Corrected case regression `node --test
  dist/scripts/lib/same-anchor-finding-preservation.test.js`:
  **22/22 pass** — one top-level draft-aware suite, one
  failing-child public-subprocess canary, and 20 staged submissions:
  three positive designs (reference, anchor-index/FNV alternative,
  `reverse-journal`), the combined `defective` overlay, eight
  journal-emission negatives each failing INV-5 alone, seven
  pre-existing single-defect overlays with unchanged signatures, and
  the starter — each staged, built, public-tested, isolation-scanned,
  graded once, and digest-verified unmodified; clean replay is run for
  the three positive designs only. This matches the verification
  table recorded on PR #196.
- `task.md`, workspace sources, and `FilePostJournal` are
  byte-unchanged by the repair; the `validation.md` digest pins were
  updated for the new grader, and `case.json` remains
  `status: "draft"`.
- `npm run lint` clean; `check:isolation` no findings.

### Residual audit notes

- The non-blind caveat from the pre-#196 audit still applies to the
  third-party implementations (written after reading the grader). The
  repaired INV-5 semantics are now *simpler* than the contract text
  requires (content matching is a strict superset of positional
  matching), which reduces residual hidden-constraint surface for
  that clause.
- Eight new negative overlays concentrate on journal emission;
  coverage of other invariants is unchanged from the pre-#196 audit,
  which found it adequate.
- The same-bytes re-grade evidence depends on uncommitted temporary
  staging artifacts. The durable substitute is the committed
  `controls/reverse-journal` positive design added by #196 — a
  different publisher writing journal records in non-decision order —
  which the regression now exercises permanently.

Verdict: **READY** — audit-only; promotion requires the recorded human
author review below.

## `retry-exhaustion-proof-boundary` — READY (audit-only, unchanged)

The case tree is byte-identical to the audited pre-#196 state (the
#196 diff touched only `same-anchor-finding-preservation`). Re-run
for completeness on current main: regression **10/10 pass**, lint
clean, isolation no findings, still unmeasured. The prior audit's
READY-by-audit verdict and its reasoning stand; the non-blind
caveat on the third-party implementation still applies.

## Phase B status — still gated on recorded human author review

Both cases pass every mechanical and fairness gate this audit can
supply. They remain `draft` because issue #193 requires recorded human
author review of source fidelity, task, reference, grading rules, and
consequence for each case, and this session is an agent review — it
cannot supply or infer that approval. Neither `case.json` status was
modified. **No frozen experiment was created and no model trial was
launched.**

The remaining path to Phase B, per the reopened issue:

1. A human reviewer records per-case approval (the operational
   significance assessments in `issue-193-case-readiness.md` are the
   agent-side input; they are not human review).
2. `case.json` promotes each approved case to `ready` with updated
   digests in a reviewed change.
3. A named frozen plan (3 independent trials × Claude Code requested
   Opus 5.5 and 3 × Codex requested GPT-6 Sol per case; maximum 12
   slots) is predeclared with pinned commit/task/workspace/grader
   hashes, then executed and reported.

Until step 1 happens for a case, launching Phase B for it would
violate the issue's freeze gate. This run therefore stops at the
re-audit record.
