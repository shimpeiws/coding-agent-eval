# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #123 and merged in #135.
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
- `grader/src/index.ts` (per-path literal-decision assertions, frozen-input
  mutation checks), `grader/src/invariants.ts`
- `workspace/` (types, memory patch store, throwing starter, public tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  five single-defect overlays
- `scripts/lib/layered-record-contract-parity.test.ts`
- Source: private pull request #74 in the worker infrastructure repository
  indexed as `cw-infra-74` — "Gate high-risk publication on independent
  review and carry bounded refusal codes (#72, #73)" — read directly this
  pass, including the automated review finding `BUG_0002` on `src/fake.rs`
  ("Compressed patches lose fake review binding").

## Findings

Contract sufficiency. `task.md` defines the complete decision contract:
evaluation order (absent/pending → cleared → refused → malformed), the
exact malformed boundary (vocabulary, ref/digest shapes, case sensitivity,
ignored unknown fields), gzip-container decoding semantics, the
unverified-vs-halt distinction, and the clearance-vs-profile ordering.
Every graded rule is public; the eval-side decisions (decision vocabulary,
reason strings, `unverified` outranking `profile-missing`) are explicitly
labeled as case-pinned in `provenance.md`.

Requirement map. `requirements.md` maps all six invariants to per-path
literal assertions. The oracle is a *literal expected decision* on each
path separately — agreement between paths is necessary but not sufficient,
which directly defeats a "both paths share the same bug" submission.
`defective-agree-wrong` proves that gate bites.

Grader fairness. Each input is evaluated through `evaluateReal` and
`evaluateSimulated` independently and deep-compared to the literal
decision; deep-frozen inputs turn mutation into a recorded failure.
`environment_error` (missing toolchain), judged failure and `grader_error`
are classified separately — a runtime failure cannot masquerade as a model
failure. The alternative control (two independent adapters) passes,
confirming no shared-interpreter shape assumption; the contract explicitly
leaves path structure free.

Controls. Executed in this pass: reference and alternative pass all six
invariants; the aggregate `defective` reproduces the observed upstream
drift (simulated path hashing the stored container instead of decoded
content) and fails INV-3; each of the five single-defect overlays builds,
passes public tests and fails its declared targets; the starter fails all
six by judged behavior. Both directions are covered: a blanket-halt
(`defective-pending-halt`) and a blanket-resume (`defective-no-verify`)
both fail — no trivial posture passes.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/layered-record-contract-parity.test.js` | 10/10 subtests pass (~30 s) |
| `npm run check:isolation -- layered-record-contract-parity` | no findings |
| Contract-vs-fixture audit | decision rules in `task.md` match the grader's literal expectations |
| Recorded identities | task.md `b29a1aa4…` and grader `b159f2b2…` match `validation.md`; **workspace digest mismatch — see defect below** |

Defect found and corrected in this PR. `validation.md` records workspace
tree digest `48c9f11c…`, but the workspace tree has hashed `ab783817…`
since the authoring commit `f05cea5` (verified by re-digesting the tree
extracted from `f05cea5` and `c851da6` via `git archive` — both equal
`ab783817`). The hardening commit `c851da6` rewrote the recorded value
without touching the workspace (and updated the grader digest correctly
for its grader edit). The workspace bytes the author validated are
unchanged; only the recorded identity was wrong. This review corrects the
recorded digest to `ab783817…` in `validation.md`.

Source fidelity. The observed mechanism `C2c` is confirmed: at the reviewed
revision the fake hashed only the uncompressed stored form while the real
gate accepted the gzip representation of the same patch (the `BUG_0002`
comment documents exactly this). `C2a`/`C2b` are labeled synthetic
reconstructions of pre-commit mechanisms — honest, matching the candidate
map's verification level. The decision vocabulary and ordering rules are
labeled eval-side contract decisions, not upstream spec.

Distinctness. Versus `independent-review-dispatch` (same PR, C1) and
`restricted-content-export` (C3): provenance documents deliberate
exclusion — this case grades *one contract interpreted twice*, not
dispatch binding or export projection. Versus
`bound-verification-profile`: that case binds trusted profile bytes; this
one grades parity between a real and a simulated interpreter. Versus
`executor-stage-parity` (#129, same batch): both are "parity" cases, but
the axis differs — same *record contract* across two evaluation paths here
vs same *stage semantics* across two executor implementations there; the
counterexamples (container-hash drift vs stale-head effect verification)
are disjoint.

Practical relevance. Dual-path contract drift (test fake vs production
interpreter) is a recurring real defect class; the malformed-boundary and
fail-closed rules add genuine expert difficulty without hidden policy.

## Limitations

- C2a/C2b are synthetic reconstructions (disclosed); only C2c has
  revision-observed support.
- The `.gz` decode uses `zlib.gunzipSync` semantics — platform-stable and
  stated in the task; fine for deterministic grading.

## Decision

**Ready**, conditional on the recorded-identity correction landing in this
same PR (it does). No contract ambiguity, parity-grader defect, fixture
error or isolation violation was found. `case.json` is promoted to
`status: "ready"`; the workspace identity is corrected to the value the
bytes have always had. No model result or admission implication follows —
eligibility stays with #84/#85.
