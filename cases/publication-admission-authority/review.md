# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #120 and merged in #136.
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
- `grader/src/index.ts` (fixture runner, admission/surface/diagnostic
  probes), `grader/src/fixtures.ts` (all eleven literal traces),
  `grader/src/invariants.ts`
- `workspace/` (types, admission service, surface and diagnostics doubles,
  throwing starter, public port tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  seven single-defect overlays
- `scripts/lib/publication-admission-authority.test.ts` (the regression that
  stages every control on a fresh workspace, runs the isolation scan,
  offline install, public tests, grading, a clean reference replay and tree
  digests)
- Source: private pull request #316 review history — finding `BUG_0001` on
  `src/review/projection-drain.ts` ("Concurrent review erases completed
  projections") — read directly this pass, including the review comment text
  and the surrounding recommendation.

## Findings

Contract sufficiency. `task.md` makes the authority rule fully public:
acquire once before the first write, writes legitimate only under live
admission, a denied attempt performs zero surface writes including its own
`error`/`in_progress` signals, per-write fencing against revocation,
release on every exit, and run-local diagnostics as the only non-admitted
report channel. The denied-contender zero-write rule is labeled a recorded
spec decision in `provenance.md` (the upstream review recommendation, not a
verified upstream policy), and it is stated openly in the task — hidden
fixtures test only disclosed behavior.

Requirement map. Every graded observable is a public behavior: the literal
write trace with per-write legitimacy judged against the live holder, the
attempt outcome/reason sequence, the diagnostic kind sequence, the final
holder and caller-plan immutability. `requirements.md` maps all six
invariants to task.md sections, fixtures and the controls that prove each
assertion bites. Invariant groups are full-trace conformance checks, not
independent causal failures — consistent with the case's own caveat.

Fixtures. All eleven literal traces were hand-verified against `task.md`
semantics: denial writes nothing and reports `refused` with the holder as
reason; `expireAfterWrites`/`expireOnAcquire` revocation yields `lost` with
the already-published count; `finalHolder` is always released; sequential
and restarted attempts share no state. The traces cover the precedence
boundaries (denied vs lost, write legitimacy judged at publish time, owner
state surviving a denial).

Grader fairness. The grader records each `publish` call's `valid` flag
against the live holder at call time — legitimacy is behavioral, not tied
to any lock implementation; the alternative control (a gating-publisher
fold) passes, confirming no hidden implementation-shape assumption. The
grader builds and imports the submitted workspace only; it never imports a
control. Grading leaves the submitted tree untouched (digest checked).

Controls. Executed in this pass: reference and the structurally distinct
alternative pass all six invariants; the aggregate defective fails INV-1
and INV-2; each of the seven single-defect overlays builds, passes the
public tests and fails its declared target in `controls/README.md`; the
pristine starter fails all six invariants by judged behavior, not by an
import or runtime error. A trivial no-op cannot pass: INV-3 requires every
planned write to land, and the disable-all overlay fails exactly there.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df` (tip of `origin/main` at review start):

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/publication-admission-authority.test.js` | 12/12 subtests pass (~49 s): every control public-builds, each defect fails its named target, starter judged failure, clean reference replay reproducible, stage identities unchanged |
| `npm run check:isolation -- publication-admission-authority` | no findings |
| Fixture hand-verification vs `task.md` | 11/11 traces consistent |
| Recorded identities (task.md SHA-256, workspace/grader tree digests via the runner's `treeDigest`) | exact match against `validation.md` (`fdaa5b4b…`, `db1222b1…`, `c72fc870…`) |

Source fidelity. The upstream finding was re-read this pass: at the
captured head, a competing review published its `in_progress` signal and
Check Run before `beginRun` admission and, on denial, wrote failure
projections over the drain-owned completed state. The case retains exactly
that boundary — write legitimacy conditioned on live admission — and
records the denied-report policy as a spec decision rather than asserting
it as historical fact. Simplifications (GitHub/lease/Check-Run collapse,
scripted interleavings instead of async races) are disclosed in
`provenance.md` and are appropriate for a deterministic Mode A case.

Distinctness. Versus the thirteen measured cases: `publication-evidence-
recovery` (same PR, `BUG_0002`) grades single-actor evidence durability
across the publish/settle boundary — a one-writer contract that cannot
express a denied contender's write; `independent-review-dispatch` binds
approval to the invoked reviewer, not competing writers on one surface;
`convergence-signal-settle` gates which signal is displayed, never write
legitimacy. Versus the other nine new cases: `cross-head-supersession`
tests supersession among admitted writers' pending records, not admission
authority; `single-flight-work-admission` tests duplicate-work admission
keying, not shared-surface write legitimacy; the lifecycle/capacity and
executor/record parity cases share the word "admission"/"surface" but
grade different mechanisms (verified during their own reviews).

Practical relevance. Publishing before acquiring, reporting one's own
failure over the owner's result, skipping fencing and leaking admissions
are realistic expert defects; the explicit contract removes ambiguity
rather than manufacturing hardness.

## Limitations

- The grader asserts diagnostic entry *kinds* and the report `reason`
  (which does name the holder); it does not assert that the `refused`
  diagnostic `detail` names the holder, though `task.md` §2 asks for it.
  Coverage gap, non-blocking: the contract rule is disclosed and the
  report-level holder binding is graded.
- Literal traces were hand-verified rather than re-derived by an
  independent scripted simulator (the precedent used one for twenty
  traces). The eleven traces here are small interleavings checked one by
  one; residual risk of an unnoticed expectation error is low but nonzero.
- The upstream incident's true interleaving is asynchronous; the case does
  not claim to reproduce timing races (disclosed).

## Decision

**Ready.** No contract ambiguity, incorrect authority ownership, grader
defect, fixture error or isolation violation was found. `case.json` is
promoted to `status: "ready"` in this review's PR; the recorded identities
are unchanged. Promotion carries no model result and no admission
implication — eligibility for a frozen measurement plan remains with
#84/#85.
