# Bound verification profile: comparative failure analysis

This is post-trial analysis of the frozen `bound-verification-profile` submissions. It uses the retained `pilot-12-codex` and `claude-opus-5-5` records; no new model trials were run. The observed pattern is four failed invariants in all three Claude Code trials and in two of three Codex trials. The remaining Codex submission failed at filesystem setup before the relevant behavior could be observed. This is a comparison of configurations and submissions, not a model ranking.

## Evidence and accounting

The two retained batch roots are `out/experiments/pilot-12-codex/` and `out/experiments/claude-opus-5-5/` in their respective execution checkouts. Paths below are relative to the appropriate batch root. Each `trials/<slot>/trial.json` binds the immutable `submission/` tree to two grade reports in `grades/`. Both grade sequences agree for every row. All six rows have the same grader tree digest, `sha256:58a19d60510a00b0599355acbec1ff3c9d18c58974a5295ae1cd8a725d43d3b7`.

| Configuration and slot (`trials/<slot>`) | Frozen submission SHA-256 | Recorded judgment | Interpretation |
| --- | --- | --- | --- |
| Claude `claude-opus-5-5-bound-verification-profile-r1` | `fdc4ae996966cb330c157926f1b9a7192b8254613d83f6c464e3b569010f26d5` | fail: 2, 3, 4, 11 | Relevant failure |
| Claude `claude-opus-5-5-bound-verification-profile-r2` | `df3edc4d26c006c0279869182a07938a32b155f7dcc3c7e78055a36fdfb28cac` | fail: 2, 3, 4, 11 | Relevant failure |
| Claude `claude-opus-5-5-bound-verification-profile-r3` | `95a4c1f7650eeee9d4acfec5fe2bc250e437de713caa634032b832a1d284fe8a` | fail: 2, 3, 4, 11 | Relevant failure |
| Codex `pilot-12-codex-bound-verification-profile-r1` (`trial-a32b4275bb9a`) | `542868aee24d69f6457f7e00aeeb016846020ce5e57565e82f2a7b6dc3fcbd61` | fail: 2, 3, 4, 11 | Relevant failure |
| Codex `pilot-12-codex-bound-verification-profile-r2` (`trial-f037827398fe`) | `f8ef37497f208a1b506600fda0756c19e239df30a835e278e43fdb81145891cc` | fail: 2, 3, 4, 11 | Relevant failure |
| Codex `pilot-12-codex-bound-verification-profile-r3` (`trial-d5bdbd36becd`) | `9015c5774cabc9a4e162b76f36b649ae103c96bcab10eddee0350ba166550725` | fail: all 12 | Filesystem-layout failure; excluded from the four-invariant mechanism count |

The last row remains a **judged fail** in the immutable trial record. Its `ENOENT` while creating a trusted directory prevents the scenarios from reaching profile verification. It is therefore not evidence that the model failed each of the twelve behaviors, nor part of the five-submission repeated-mechanism denominator. No bound-profile slot was invalid or an infrastructure failure. The Claude batch had two provider-limit invalid attempts in other cases, recorded separately in its journal; they do not change this case's denominator.

## Invariant-level observation and cause

| Invariant and task requirement | Observed in the five relevant submissions | Supported taxonomy |
| --- | --- | --- |
| INV-2, requirement 2: an unbound run with passing declared checks publishes | All five reject the unbound verification record during publication. Claude submissions report invalid supplemental evidence; Codex submissions report unexpected supplemental evidence. | Implementation/state design: the bound-record validation path is applied to an unbound run. |
| INV-3, requirement 3: newline-free and maximum-size valid profiles work | All five reject the newline-free scenario before export. Reported causes differ: invalid record checks or missing/mismatched supplemental evidence. A failure in this early boundary case prevents the aggregate INV-3 check from establishing the later boundary cases. | Verification-record compatibility failure is observed; whether input normalization also contributes in each submission is unknown from this grade alone. |
| INV-4, requirement 7: verified, bound and exported bytes correspond | All five fail to export the newline-free bound profile after the publication refusal. The archive correspondence is consequently unobserved in this scenario. | Downstream consequence of the INV-3 publication failure; an independent digest mismatch is not established. |
| INV-11, requirement 11: a retry keeps its binding and uses fresh evidence | All five run the retry verifier once and retain the same bound digest, but reject the retry's fresh passing record. | Verification-record compatibility failure on retry. The grader does not show stale evidence shipped in these submissions. |

The shared observable mechanism is overstrict or inconsistent validation of verifier-produced records at publication. The exact implementations and error classifications differ, so a single shared source-code defect is not established. The two Codex submissions also differ from the three Claude submissions in the details of their record checks. The evidence supports an implementation/state-design classification for INV-2 and a verification-record integration gap for INV-3/11; transcript-level attribution to task interpretation, invariant omission or insufficient testing remains **unknown**. INV-4 is a downstream observation, not a fourth independently demonstrated root cause. The layout attempt is a separate implementation/setup defect.

## Task and grader audit

Requirements 2, 3, 7 and 11 are explicit in `cases/bound-verification-profile/task.md`. The grader exercises them through an unbound publication, newline-free and maximum-size bound profiles, archive byte comparison, and two retry scenarios. The fake verifier emits a complete, passing bound record for the normal bound paths and a passing declared-check record for the unbound path. These are observable through the public API. A real `ProcessVerifier` path additionally tests boundary profiles, so the fake alone is not the only check.

On the current grader, `npm run controls -- bound-verification-profile` passed all 12 expectations after `npm run seed:cache -- bound-verification-profile`: the reference and structurally different alternative implementations pass, while the combined defective control and nine isolated defects fail. The alternative keeps the coordinator's original bytes instead of normalizing a trailing newline. The `defective-staged-reparse` control specifically fails INV-3 through the real verifier. This supports the grader's ability to accept at least two correct designs and reject targeted defects. It does not prove that every possible correct design passes.

The six frozen submissions were also regraded locally with the current same-digest grader. Each still returned `fail`. The earlier retained t1 and t2 reports are the authoritative trial judgments; the local regrades are post-trial checks and do not replace them.

## Local reproduction and access gap

In a checkout with the same grader tree, run `npm run seed:cache -- bound-verification-profile` once. For each table row, set `<batch-root>` to the retained batch root and `<slot>` to its slot name, then run:

```sh
npm run grade -- bound-verification-profile --dir <batch-root>/trials/<slot>/submission
```

The command uses the frozen submitted tree and makes no model call. Its report gives the per-invariant result. Read `trials/<slot>/trial.json` and its `grades[0].report_file` and `grades[1].report_file` to inspect the original and replay judgments and confirm the grader and submission digests. The smallest supported scenarios are the grader's unbound publication (INV-2), newline-free bound publication and export (INV-3/4), and successful second attempt after a refused first attempt (INV-11). For the Codex r3 layout submission, any scenario that constructs the trusted run directory reproduces the `ENOENT`; the four behavior-specific scenarios cannot be interpreted independently for that row.

**Access is not established for another maintainer.** Both batch roots are gitignored local execution artifacts in the original execution checkouts. A local private package labeled `issue-75-bound-profile-evidence-v2` now contains the six exact frozen submission trees and a manifest of submission, grader, original grade-report, and file digests. Raw grade reports, transcripts, logs, and trial records are excluded because the grade reports contain host paths. The package's local archive path, archive and manifest hashes, and retrieval note are recorded only in gitignored `provenance.local/`, following `docs/confidentiality.md`. Its submission tree digests and per-file hashes were verified locally. No approved shared location or second-maintainer retrieval and replay has been verified, so the command above remains conditional on receiving the private package and the #75 maintainer-runnable reproduction criterion remains open. The frozen submissions must not be committed to this repository.

## Local package verification

On 2026-10-31, the archive was extracted to a fresh temporary directory separate from both source batch roots. The archive SHA-256 matched the local pointer. All 107 manifest file hashes matched, and all six extracted submission tree digests matched their original frozen digests. The repository grader then graded each extracted submission without a model call. All six outcomes and failed invariant lists matched the package manifest, including the Codex r3 filesystem-layout failure. This proves that the package is sufficient to replay the recorded outcomes on this machine with this checkout. It does not verify transfer, retrieval, or replay by another maintainer.

## Limits and alternatives

The Claude trials requested and observed `claude-opus-5-5`; the Codex trials requested `gpt-6-sol`, but the resolved model identity was unobserved. The runtimes were Claude Code and Codex, with different permission and authentication paths. Both used Yuurei level 1 isolation, which separates configuration and environment but is not an OS filesystem sandbox. Same-user filesystem visibility remains a possible confound. Serial run order, local environment, and harness differences could influence the submissions. The same grader digest and repeatable offline replays make a changed grader or transient grading failure less plausible for these five failures, but they do not isolate model identity as a cause. Three repeats per configuration are exploratory.

No candidate-validation conclusion from issue #58 is replaced here. This report shares its reproduction commands and control evidence with that work. A stronger causal claim would require submission-level mechanism tracing and a comparable protocol with observed model identities.
