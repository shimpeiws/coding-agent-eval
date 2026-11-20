# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #124 and merged in #135.
Reviewer: Devin agent run for #137 in a fresh session and worktree,
independent of the implementation run (per the operator's ruling that a
separate session satisfies independence; implementation runs for #120–#129
were a mix of Devin and OpenCode sessions, none shared with this review).
This document records the materials examined, the findings, the
source-access depth and the readiness decision. It is not a model trial and
makes no claim about model behavior.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (scenario assertions over remote rows, evidence
  records, job snapshots and reports), `grader/src/invariants.ts`
- `workspace/` (types, FakeRemote, FileEvidenceSink/FailingEvidenceSink,
  throwing starter, public component tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  five single-defect overlays
- `scripts/lib/review-drain-planning-isolation.test.ts`
- Source: private pull request #316 review history — the `--dry-run`
  findings (`BUG_0004` "Dry-run closes recovered comment jobs" and the
  shadow-review finding that a dry-run burns retry attempts via
  `beginProjectionAttempt`) — read directly this pass.

## Findings

Contract sufficiency. `task.md` defines the two-obligation job model
(remote publish exactly once; durable evidence attestation), the
marker-confirmation rule (intent equality, not key equality), the
plan/commit effect split including the deliberately permissive middle
ground (plan *may* settle an evidence-only gap transactionally or defer
it — both accepted), the terminal `stopped` state, and the restart
durability requirement. Eval-side decisions (job vocabulary, plan action
names, confirmed-marker semantics, attempt accounting) are labeled as
case-pinned in `provenance.md`.

Requirement map. `requirements.md` maps all seven invariants to literal
post-conditions on observable state — remote rows, durable evidence
records, job snapshots, report fields — never internals. The
accept-both-designs rule (INV-4: settling during plan is accepted *iff*
the reconciliation record is durable at that point) is asserted
behaviorally, so neither the reference's settle-in-plan nor the
alternative's defer-to-commit is privileged.

Grader fairness. Scenarios run through the public `createDrain(deps)` API
with fresh temporary workDirs; the grader never imports a control. Both
extremes fail: `defective-publish-in-plan` (plan performs remote effects)
and `defective-block-local` (plan/commit never write reconciliation
evidence) — the contract discriminates real effect authority, not a
mode flag. `defective-blind-repost` proves the marker rule bites on the
commit path too. Error classification (`environment_error` /
`grader_error` vs judged failure) is explicit.

Controls. Executed in this pass: reference (snapshot store, transactional
plan settle) and alternative (append-only journal, pure planner — safety
by construction) pass all seven invariants; the aggregate `defective`
reproduces the combined C4a+C4b source shape and fails six invariants;
each of the five single-defect overlays fails its declared targets,
isolating each axis; the starter fails all seven by judged behavior.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/review-drain-planning-isolation.test.js` | 10/10 subtests pass (~25 s) |
| `npm run check:isolation -- review-drain-planning-isolation` | no findings |
| Contract-vs-scenario audit | the plan/commit effect rules and marker semantics in `task.md` match the grader's literal post-conditions |
| Recorded identities | task.md `2ab31da2…` and grader `c78c26b1…` match; **workspace digest mismatch — see defect below** |

Defect found and corrected in this PR. `validation.md` recorded workspace
digest `2986488d…`, which matches neither the pre-hardening tree
(`1143b22c…` at `9993550`) nor the post-hardening tree (`f62b6fe2…` at
`c851da6`, verified by `git archive` extraction + re-digest). The
hardening commit legitimately changed `workspace/src/types.ts` but wrote
an incorrect workspace identity. This review corrects the recorded digest
to `f62b6fe2…`.

Source fidelity. C4a (dry-run consuming the bounded attempt budget) and
C4b (marker-based settlement during planning, with the stale-marker
subtlety the upstream code-read supports) both appear in the upstream
review record; provenance honestly grades C4b as code-read evidence only.
The combined `defective` mirrors the upstream combined condition; the
single defects isolate each axis. The permissive "plan may do durable
local evidence work" rule is justified from the upstream fix record and
disclosed.

Distinctness. Versus `publication-evidence-recovery` (same PR): that case
grades evidence durability for a settled job inside one pass; this case
grades *which pass may perform which effect* over the same drain — the
plan-mode attempt burn and marker-settle counterexamples cannot be
expressed there. Versus `completed-run-adoption`: adoption of already-
completed work vs in-flight obligation discharge. Versus
`durable-review-state`: durable state, but no remote/effect-authority
split. The effect-authority axis is new to the corpus.

Practical relevance. Dry-run side effects, stale-marker acceptance,
attempt-budget burn and lost-evidence reposting are realistic drain/outbox
defects; the accept-both-designs rule keeps legitimate implementations
passing.

## Limitations

- C4b rests on code-read evidence rather than an executed upstream
  reproduction (disclosed in `provenance.md`).
- The stale-marker "second row" behavior models a remote without dedup —
  stated in the task; appropriate simplification.

## Decision

**Ready**, conditional on the recorded-identity correction landing in this
same PR (it does). No contract ambiguity, effect-authority error, grader
defect or isolation violation was found. `case.json` is promoted to
`status: "ready"`; the workspace identity is corrected to the value the
current bytes hash to. No model result or admission implication follows —
eligibility stays with #84/#85.
