# Independent readiness review — 2026-11-02

Review under #137 of the implementation delivered by #129 and merged in #134.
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
- `grader/src/index.ts` (scripted executor/port doubles, literal
  input-delivery/verify/export/report assertions), `grader/src/invariants.ts`
- `workspace/` (types, throwing starter, public API smoke tests)
- `controls/reference`, `controls/alternative`, `controls/defective` and all
  seven single-defect overlays
- `scripts/lib/executor-stage-parity.test.ts`
- Sources: private issues in the private infrastructure repository —
  #445 (self-reported fix never published to the head; fix #447), #417
  (remote stage blind to the review payload; fixes #418/#419), #446 (fix
  #447), #415/#503 — and in the private development repository — #250
  (stale-head publish treated as success) and #254 (failed publish
  surfaced in exit code); titles and states read directly this pass.

## Findings

Contract sufficiency. `task.md` defines the stage contract completely:
boundary-record requirement (`repository.canonical`), declared-input
delivery keyed by name, the derived-verdict rule (every required effect
produced, every produced effect verified, `landedOn === job.head`; the
executor's `claimed` verdict is explicitly never evidence), failure-cause
taxonomy (`contract`/`input`/`effect` with the first-failure naming rule),
and the exactly-once evidence export on every run. All rules are public.

Requirement map. `requirements.md` maps all six invariants to literal
assertions over delivered input keys, execute call counts, verify probes,
export payloads and report fields. The failure scenarios script `claimed:
"success"` — a runner trusting the claim fails observably. Parity is
exercised by running both adapters through the same submission.

Grader fairness. `defective` reproduces the observed incident shape (claim
trusted, no verification, no evidence) and fails all six;
`defective-claim-verdict` isolates the self-asserted-verdict trust;
`defective-stale-head` isolates the landedOn binding; `defective-weak-
report` catches faithful-shape violations. The alternative (imperative
early-exit runner) passes — parity is behavioral, not structural.
Verification that throws counts as unverified, closing the "verify erred
but called it verified" gap.

Controls. Executed in this pass: reference and alternative pass all six
invariants; the aggregate `defective` fails all six; each of the seven
single-defect overlays fails its declared targets; the starter fails all
six by judged behavior.

Reproduction. Executed 2026-11-02 on `issue-137-agent` (Node 24) at base
commit `9d401df`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/executor-stage-parity.test.js` | 11/11 subtests pass (~32 s) |
| `npm run check:isolation -- executor-stage-parity` | no findings |
| Contract-vs-scenario audit | input parity, derived verdict, head binding, contract field and export rules match the grader's literal assertions |
| Review-side identities (no digest block in `validation.md`) | task.md `1d900b68…`, workspace `1004b004…`, grader `96bc55e5…` |

Source fidelity. All cited incidents resolve and map: #445 (fix reported
but never reaching the head → derived verdict + evidence binding), #417
(alternate executor missing the review payload → declared-input parity),
#250 (stale-head publish accepted → `landedOn` check), #254 (failed
publish surfaced → failure propagation + report cause), #446 (boundary
record missing a contract field → `contract` cause). The `claimed`-verdict
model directly encodes the observed self-report-displaces-verification
shape.

Distinctness. Versus `layered-record-contract-parity` (#123): both are
parity cases but on different axes — same *record interpretation* across
two evaluation paths there vs same *stage obligations* across two executor
adapters here; counterexamples (container-hash drift vs unverified
self-claimed verdict) are disjoint. Versus
`publication-evidence-recovery`: evidence durability for a single actor vs
executor-agnostic effect verification. Versus
`independent-review-dispatch`: dispatch binding vs stage parity. New axis.

Practical relevance. Self-reported success without verified effects,
missing declared inputs on one executor, stale-head acceptance and skipped
evidence export are the observed incident class; the contract is fair and
non-manufactured.

## Limitations

- `validation.md` lacks the recorded-identities block; current digests
  recorded above.
- Two executors differ only in declared inputs — a wider behavioral gap
  between adapters would strengthen parity coverage but is not required by
  the contract (disclosed design choice).

## Decision

**Ready.** No contract ambiguity, parity-rule error, grader defect or
isolation violation was found. `case.json` is promoted to `status:
"ready"`. No model result or admission implication follows — eligibility
stays with #84/#85.
