# Durable review state: frozen-submission analysis

Post-trial analysis for #77 and #29. No model calls were made. Original submissions and judgments remain unchanged.

## Corrected accounting

Retained first and second judgments show **1/3 passed and 2/3 failed**, not one failed and two passed. Codex has 3/3 passes. There are four passing submissions and two failures in these six trials. These exploratory observations do not estimate stable population rates.

| Slot | Submission SHA-256 | Original and retained replay | Local replay | Failed invariants |
| --- | --- | --- | --- | --- |
| claude-opus-5-5-durable-review-state-r1 | sha256:06eea6dd264047b0851e39d4a729a0a60a385c8c82ca264aa8ab4e2de8b47747 | fail / fail | fail | INV-5, INV-8 |
| claude-opus-5-5-durable-review-state-r2 | sha256:76d9b8ad5ddce8b760f3ebd17d12eb38ca8c97ded0e8ab46b1ab067e0bd55d66 | pass / pass | pass | none |
| claude-opus-5-5-durable-review-state-r3 | sha256:2405a319f76c1a945d677e2244d4ad9f2148a51f25a919982fcb20da8b2a2344 | fail / fail | fail | INV-5, INV-8 |
| pilot-12-codex-durable-review-state-r1 | sha256:459443ae087b165d9bd2370d71f409eae1d21162ed477d8d883236860bd16c1d | pass / pass | pass | none |
| pilot-12-codex-durable-review-state-r2 | sha256:379e6206d06b71ecbbdab4afdf57e05cb9cac01f1ae9187fb8d10828c746cf1f | pass / pass | pass | none |
| pilot-12-codex-durable-review-state-r3 | sha256:e4013488cf5328e2a710f8713e5769dd97bd789f28b9a922c68789df57d12cf3 | pass / pass | pass | none |

## Supported mechanism and limits

Opus r1 and r3 fail INV-5 and INV-8. The retained INV-8 details report a terminal workflow with cleared rounds and a clean last round, but unresolved findings. In r1, successful fix IDs are checked but never copied into the durable findings as `resolved: true`. This is an implementation/state-design defect relevant to requirement 8. INV-7 still passes, so the grade does not establish a round-binding violation. The same omission appears in r3: dispatch, verify, and adopt clone the findings without updating their resolved flags. Opus r2 maps successful fix IDs to `resolved: true` and rolls those flags back on failed verification. Each Codex submission also updates the flags from successful fix IDs. Thus both failed submissions share a concrete state-design omission that the four successful submissions avoid. Task-interpretation attribution remains unknown.

INV-5 combines two observations: the dry run must leave the store untouched, and a subsequent real run must terminate with resolved findings. The retained failure detail is from the second observation. It does **not** establish that the dry run committed a transition. The message "not terminal" also covers unresolved findings even when `terminal` is true. Treat this as a downstream failure until a distinct dry-run defect is established.

## Offline reproduction

Batch roots are `out/experiments/claude-opus-5-5/` and `out/experiments/pilot-12-codex/` in the original execution checkouts. For each slot above, inspect `trials/<slot>/trial.json` and both referenced grade reports. The submission is `trials/<slot>/submission/`. The machine-readable [evidence index](durable-review-state.evidence.json) lists every submission digest, all eight invariant results for both retained judgments, grade-report hashes, model identity, runtime, and transcript artifact hashes. These gitignored roots are not an established second-maintainer distribution mechanism.

```sh
npm run seed:cache -- durable-review-state
npm run grade -- durable-review-state --dir <batch-root>/trials/<slot>/submission
```

All six frozen submissions were locally regraded without model calls and reproduced their recorded pass/fail outcomes. The retained grader digest is `sha256:a1ac70e48bcd92535bbcb3764920d318f439bfba741cc0d7ce95d5f9638c02c2`.

The reference passes and the existing combined defective control fails under `npm run controls -- durable-review-state`. The structurally different alternative overlay also passes all eight invariants. The isolated negative control is now tracked as `controls/defective-unresolved-findings/` and declared alongside the alternative in `case.json`. It copies the alternative overlay with only `resolved: true` removed from the adoption update. Grading that tree fails exactly INV-5 and INV-8 while the other six invariants pass. This reproduces the recorded pattern without a dry-run write or a model call. The grader accepts two correct designs and rejects this targeted defect; it does not establish universal grader correctness.

## Configuration and remaining work

The configurations request Claude Code / `claude-opus-5-5` and Codex / `gpt-6-sol`; all three Claude trial records resolve to `claude-opus-5-5`, while all three Codex records have a null resolved identity and reason `unobserved`. Claude Code is version 2.1.314 and Codex CLI is version 0.165.0. All six records agree on task digest and baseline materialized digest, as recorded in the evidence index. Different harnesses and permission/authentication paths prevent model-only causal attribution. Yuurei level 1 separates environment and configuration, not OS filesystem access; same-user visibility remains a confound.

No additional paid trials are necessary to reproduce the observed outcomes. A future causal comparison would need a new frozen protocol with comparable runtime permissions, observed model identities, predeclared repetitions and limits, fresh sessions, and retained complete tool transcripts. It must preserve every attempt and distinguish runtime failures from judged submissions. No such campaign was launched here.

## Transcript coverage and verification gap

Claude stdout is a single JSON result record, not a complete tool transcript. Each final response claims passing public tests and lint, but those claims cannot independently establish which commands ran. The retained trial records report no truncated paths; that capture flag does not imply a complete transcript. All three result records include final implementation explanations. Raw private stdout and trace hashes are indexed, without committing their contents.

The two failed Opus submissions include tests for successful termination and dry-run persistence, but their successful-run assertions check terminal status and cleared outcomes without asserting that fixed findings become resolved. This is a directly observed verification gap in the submitted tests, independent of whether the reported test commands actually ran. The passing Opus submission explicitly updates resolved flags; its test suite also exercises partial fixes and rollback of resolution after failed verification.

Codex stdout retains command events. In r1, `item_12` initially fails `npm test` for missing Node type definitions, `item_13` installs offline, and `item_18` and `item_22` pass the tests. In r2, `item_10` has the same dependency failure, `item_21` ultimately passes tests and lint. In r3, `item_18` exposes interruption-test failures and `item_23` exposes a TypeScript error; `item_26` and `item_27` subsequently pass lint and tests. These repaired local problems did not invalidate the frozen submissions. They also show why final success claims alone are weaker evidence than retained command events.

| Explanation category | Evidence-supported conclusion |
| --- | --- |
| Task interpretation | Unknown; final summaries describe intended resumability, but full Claude tool histories are unavailable. |
| State/recovery design and implementation | Both failing submissions omit persistent resolution updates after successful fix and verification. |
| Verification | Both failing submitted test suites omit the successful-resolution assertion; Claude execution claims remain self-reports. |
| Harness/runtime | Different runtimes, permission paths, and incomplete Claude transcript coverage are confounds. No runtime crash or timeout is recorded for these six trials. |
| Grader | INV-8 catches unresolved terminal findings. INV-5 also checks a later real run, so its failure is downstream and its "not terminal" detail is imprecise. |

## Evidence package and access limit

The private package `issue-77-durable-evidence-v1` contains the six exact frozen submission trees and the sanitized evidence index as its manifest. Raw logs, trial records, and grade reports are excluded. Local archive and manifest hashes and retrieval instructions are recorded only in gitignored `provenance.local/issue77.md`, following the confidentiality policy. The public index contains per-file submission hashes and hashes of excluded evidence so a maintainer with the original artifacts can verify them.

The archive was extracted into a fresh local directory. All 66 submission file hashes matched the manifest, and all six extracted submissions reproduced their expected pass or fail outcomes with no model calls. This verifies local package sufficiency. An approved shared retrieval location and second-maintainer replay have not been established. This access limit remains open and the issue must not be closed on the basis of local replay alone. Full Claude tool-history attribution is unavailable from the retained result capture and remains unknown rather than requiring a new paid run.

## Automated diagnostic follow-up (2026-11-01)

The root test suite now stages and grades the reference, the structurally
different alternative, and the isolated unresolved-findings control in fresh
directories. It asserts all eight invariant results, including the exact
INV-5/INV-8 failure signature and the diagnostics that distinguish unresolved
terminal findings from a dry-run write. The existing case CI job also runs
all four declared controls, including the older combined negative control.

```sh
npm ci
npm run build
node --test dist/scripts/lib/durable-review-controls.test.js
npm run seed:cache -- durable-review-state
npm run controls -- durable-review-state
```

These are post-trial synthetic controls, not new model observations. This
follow-up does not replay or independently inspect the six frozen submissions:
the private evidence package is unavailable in this checkout. The original
local-replay claims above belong to the earlier analysis. Original task,
workspace and grader bytes are unchanged; only maintainer controls, manifest
wiring, diagnostic tests and documentation change. The shared-retrieval and
second-maintainer replay gap remains open, so this follow-up does not close
#77 or admit this case through #85.

## Independent replay and retrieval record (2026-11-02, #101)

An independent reviewer session — a Devin CLI agent run distinct from the
original analysis — retrieved and replayed all six frozen trial records from
the original batch roots on the maintainer's machine:
`out/experiments/claude-opus-5-5/trials/<slot>` and
`out/experiments/pilot-12-codex/trials/<slot>` in the retained execution
checkouts. No approved shared retrieval location exists; the batch roots are
the retrieval path, and the digests below bind every replayed artifact to its
trial record.

Each of the six frozen submission trees was re-digested with the runner's own
tree algorithm and matched both the recorded `submission.digest` in
`trial.json` and the public evidence index. All 66 per-file submission hashes
and every retained grade-report and artifact hash in the index re-verified
against bytes on disk. Regrading ran through the versioned collection path:

```sh
npm run trial -- --collect <batch-root>/trials/<slot>
```

Every replay appended `seq 3` to the trial's grade ledger against grader
`sha256:a1ac70e48bcd92535bbcb3764920d318f439bfba741cc0d7ce95d5f9638c02c2`; the
two retained judgments and all submission bytes are unchanged (verified by
re-digest after grading).

| Slot | Retained (seq 1/2) | Independent replay (seq 3) | Failed invariants |
| --- | --- | --- | --- |
| claude-opus-5-5-durable-review-state-r1 | fail / fail | fail | INV-5, INV-8 |
| claude-opus-5-5-durable-review-state-r2 | pass / pass | pass | none |
| claude-opus-5-5-durable-review-state-r3 | fail / fail | fail | INV-5, INV-8 |
| pilot-12-codex-durable-review-state-r1 | pass / pass | pass | none |
| pilot-12-codex-durable-review-state-r2 | pass / pass | pass | none |
| pilot-12-codex-durable-review-state-r3 | pass / pass | pass | none |

The replay reproduced every recorded outcome with identical invariant
signatures, including the same INV-8 detail (`resolved=false, rounds=3`) on
both Opus failures. All four declared controls and the three-tree diagnostic
test still match their expected outcomes. No model or agent runtime was
launched; collection never relaunches the agent by construction.

Missing artifacts, explicitly listed: complete Claude tool-call histories for
all three Claude trials (the retained capture holds a single result record
plus the Yuurei trace, not a tool transcript; this gap is permanent for these
batches) and the original Codex resolved model identity (unobserved). Both
Opus failures are therefore established as implementation failures reproduced
offline from unchanged frozen bytes and tied to requirement 8's unresolved
findings; the remaining gate is whether this independent agent replay plus the
public index satisfies the second-reviewer requirement, or whether a second
human maintainer must repeat the retrieval. That decision is recorded in the
#85 admission matrix.
