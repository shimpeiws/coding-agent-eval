# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #122 and merged in #136.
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
- `grader/src/index.ts` (event runner, recording publication sink),
  `grader/src/fixtures.ts` (all sixteen event scripts),
  `grader/src/invariants.ts`
- `workspace/` (types, throwing starter, public sink tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  eight single-defect overlays
- `scripts/lib/cross-head-supersession.test.ts`
- Source: private pull request #316 review history — finding `BUG_0003` on
  `src/review/projection-drain.ts` ("Withdrawn advisories publish on older
  heads") — read directly this pass.

## Findings

Contract sufficiency. `task.md` fixes every rule the fixtures exercise:
commit-order recency, authority = most recently committed `complete`
review, `degraded` never constitutes or displaces authority (same head
included), drain-time legitimacy (`job.head === authority.head` and the
finding observed), stale jobs superseded even when the newer review
re-observed the finding id, and drain idempotence. The
complete-versus-degraded authority definition is a recorded spec decision
in `provenance.md`, disclosed openly in the task — nothing graded is
undisclosed.

Requirement map. `requirements.md` maps all seven invariants to sections,
fixtures and proving controls. Graded observables are the per-drain
journal entry sequences and the publish call sequence — pure behavior,
agnostic to internal representation.

Fixtures. All sixteen event scripts were hand-verified against `task.md`:
the precedence boundaries (stale head superseded even with a re-observed
finding; absent finding on the authoritative head superseded; degraded
never authorizes nor erases; later complete re-reviews supersede;
`enqueued-before-commit` jobs judged at drain time; second drain consumes
nothing; two independent boards share no queue).

Grader fairness. The oracle compares recorded journals and publishes;
either a journal+queue design or a per-head latest map passes — the
alternative control does. The grader builds/imports the submission only,
never a control; inputs are cloned and checked unmutated; grading leaves
the tree untouched. No blanket behavior can pass: `blanket-drop-all` fails
INV-3 and `publish-all-pending` fails INV-1/INV-2, so the gate requires
real adjudication in both directions.

Controls. Executed in this pass: reference and alternative pass all seven
invariants; the aggregate defective fails INV-1/INV-2/INV-3; each of the
eight single-defect overlays builds, passes public tests and fails its
declared target — including the subtle ones (`enqueue-time-check`,
`cross-head-finding`, `degraded-takes-authority`, `shared-queue`). The
starter fails all seven by judged behavior.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/cross-head-supersession.test.js` | 13/13 subtests pass (~48 s) |
| `npm run check:isolation -- cross-head-supersession` | no findings |
| Fixture hand-verification vs `task.md` | 16/16 scripts consistent |
| Recorded identities | task.md `625b2273…`, workspace `d8244489…`, grader `7e73434b…` — exact match against `validation.md` |

Source fidelity. The upstream finding describes pending jobs resolved
against the head they were created under, so a stale job outlives a newer
authoritative review — the case retains exactly that boundary (legitimacy
re-judged at drain time). The authority definition is labeled a spec
decision, not upstream policy; simplifications are disclosed.

Distinctness. Versus `finding-ledger-across-heads` (same subsystem): that
case reconciles finding *carriage* across heads; this one arbitrates
whether a *delayed side effect* may land — an H1 job publishing after a
complete H2 commit is inexpressible there. Versus `convergence-signal-
settle`: display gating, no pending-job liveness rule. Versus
`publication-admission-authority` (#120): admission authority over *who
writes*; this is *whether delayed work stays legitimate* — complementary
boundaries on the same subsystem, disjoint counterexamples.

Practical relevance. Enqueue-time vs drain-time legitimacy,
complete/degraded authority and cross-board state leaks are realistic
expert defects in outbox/drain systems.

## Limitations

- Fixture expectations were hand-verified, not re-derived by an
  independent scripted simulator.
- The degraded-quality dimension is a synthesized policy (disclosed); the
  source finding supports the stale-head mechanism, not the
  complete/degraded distinction.

## Decision

**Ready.** No contract ambiguity, authority-rule error, grader defect,
fixture error or isolation violation was found. `case.json` is promoted to
`status: "ready"` in this review's PR; recorded identities are unchanged.
No model result or admission implication follows — eligibility stays with
#84/#85.
