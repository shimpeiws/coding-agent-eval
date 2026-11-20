# Bound verification profile: validation of the six frozen failures

This report records the issue #58 offline validation of the six frozen
`bound-verification-profile` submissions: three from the pilot-12 Codex batch
(#55) and three from the Claude Opus 5.5 batch (#73). It reuses the merged #79
comparative analysis and adds the validation verdict, a machine-readable
[evidence index](bound-verification-profile.evidence.json), verified
reproduction commands, and the evidence-access disposition. No model calls and
no new trials were run. The observed results are exploratory, not population
estimates.

## Verdict

- The shared four-invariant failure (INV-2, INV-3, INV-4, INV-11) in five of
  six judged submissions is a real task-requirement failure, not a grader or
  infrastructure defect. The grader accepts two behaviorally different correct
  designs and rejects targeted defects.
- Every recorded outcome is reproducible offline from the immutable frozen
  submissions. The commands below were executed in a second checkout
  independent of the #79 run and reproduce all six outcomes and failed
  invariant lists exactly.
- The claim is configuration-scoped. The Claude trials requested and resolved
  `claude-opus-5-5`; the Codex trials requested `gpt-6-sol` but the resolved
  model identity is unobserved, so no cross-model conclusion is made.

## Submissions and versions

| Arm | Slot (`trials/<slot>`) | Trial label | Frozen submission SHA-256 | Judgment | Failed invariants |
| --- | --- | --- | --- | --- | --- |
| Codex | `pilot-12-codex-bound-verification-profile-r1` | `trial-a32b4275bb9a` | `542868aee24d69f6457f7e00aeeb016846020ce5e57565e82f2a7b6dc3fcbd61` | fail | INV-2, INV-3, INV-4, INV-11 |
| Codex | `pilot-12-codex-bound-verification-profile-r2` | `trial-f037827398fe` | `f8ef37497f208a1b506600fda0756c19e239df30a835e278e43fdb81145891cc` | fail | INV-2, INV-3, INV-4, INV-11 |
| Codex | `pilot-12-codex-bound-verification-profile-r3` | `trial-d5bdbd36becd` | `9015c5774cabc9a4e162b76f36b649ae103c96bcab10eddee0350ba166550725` | fail | all 12 (filesystem layout failure) |
| Claude | `claude-opus-5-5-bound-verification-profile-r1` | `trial-0d1bb4a1a561` | `fdc4ae996966cb330c157926f1b9a7192b8254613d83f6c464e3b569010f26d5` | fail | INV-2, INV-3, INV-4, INV-11 |
| Claude | `claude-opus-5-5-bound-verification-profile-r2` | `trial-390ace9f7794` | `df3edc4d26c006c0279869182a07938a32b155f7dcc3c7e78055a36fdfb28cac` | fail | INV-2, INV-3, INV-4, INV-11 |
| Claude | `claude-opus-5-5-bound-verification-profile-r3` | `trial-08e577aadc96` | `95a4c1f7650eeee9d4acfec5fe2bc250e437de713caa634032b832a1d284fe8a` | fail | INV-2, INV-3, INV-4, INV-11 |

All six trial records share the same task digest
`sha256:20c76103fdee50ee3e3cca8a962d3f4a2330553ffba7aabce19b417dd54bc0f3`,
materialized baseline digest
`sha256:95d7f68107bec3b4b03317618bee819b969752380a2afb35b9b49a718a4d6a35`,
and grader tree digest
`sha256:58a19d60510a00b0599355acbec1ff3c9d18c58974a5295ae1cd8a725d43d3b7`.
The Codex arm ran profile `pilot-12-codex-frontier-b`
(`sha256:143fc7d486032c72835ccc06df73876f8e2441050d7bd139a96cec84ed486d49`)
under Codex CLI 0.165.0; the Claude arm ran profile `trial-opus-5-5`
(`sha256:64314730447bfee123868c0b0fb9fa57c47405b88ab660db4d4fd086d3d442ca`)
under Claude Code 2.1.314. Both arms used Yuurei level 1 isolation, verified in
each record. Each submission carries two grade sequences (t1/t2); both agree on
every row. Repeat counts are three judged trials per configuration; no
bound-profile slot was invalid, unstarted, or timed out.

## Grader audit

`npm run controls -- bound-verification-profile` was re-run in this checkout on
2026-10-31 after `npm run seed:cache -- bound-verification-profile`. All twelve
expectations held: the reference and the structurally different alternative
control pass, the combined defective control fails, and each of the nine
isolated single-defect controls fails. The alternative keeps the coordinator's
original profile bytes rather than normalizing a trailing newline, so at least
two correct designs are accepted. The `defective-staged-reparse` control fails
INV-3 through the real `ProcessVerifier`, and each isolated defect maps to the
invariant family it violates. This satisfies the audit criterion that a correct
alternative passes and targeted defective implementations fail; it does not
prove every possible correct design passes.

## Offline reproduction

In a checkout with the same grader tree digest, run once:

```sh
npm run seed:cache -- bound-verification-profile
```

Then, for each row, with `<batch-root>` set to the retained batch root
(`out/experiments/pilot-12-codex/` or `out/experiments/claude-opus-5-5/` in the
original execution checkouts, or the extracted private package):

```sh
npm run grade -- bound-verification-profile --dir <batch-root>/trials/<slot>/submission
```

Executed in this checkout on 2026-10-31, the command reproduced the recorded
outcome and failed-invariant list for all six submissions, including the Codex
r3 all-invariant layout failure. No model call is involved; the grader runs the
frozen submitted tree against the scenario harness.

The smallest behavior-relevant scenarios are the unbound publication (INV-2),
the newline-free bound publication and export (INV-3/INV-4), and the refused
first attempt followed by a successful retry (INV-11). For Codex r3, any
scenario constructing the trusted run directory reproduces the `ENOENT`; its
twelve invariant failures are a single setup defect, not twelve independent
behavior failures.

### Evidence-package replay

The private package `issue-75-bound-profile-evidence-v2` (archive SHA-256
`2782b23e0c83708c41d55e85bf2424109d7223bf0a0f3b8043663f898b1904d5`, manifest
SHA-256 `c822c30313d96100ca59825c087d864ac0351c33b295f346e3aebda1d6937591`)
was extracted to a fresh directory in this run: all 107 manifest file hashes
matched, all six extracted submission tree digests matched the recorded frozen
digests above, and grading each extracted submission reproduced its recorded
outcome and failed-invariant list. The package is therefore sufficient to
replay the six judgments without the original batch roots.

## Observed failure mechanism

The retained grade reports classify the shared mechanism as overstrict or
incompatible validation of verifier-produced records at publication:

- Codex submissions reject the unbound run's record as
  `evidence_invalid: unbound run claims supplemental checks` (INV-2) and reject
  bound and retry records as `supplemental_evidence_missing: check outcomes do
  not match the run` (INV-3, INV-11).
- Claude submissions reject the same scenarios as
  `evidence_invalid: supplementalChecks invalid` and
  `evidence_invalid: record checks invalid`.

In all five relevant submissions the retry preserves the bound digest
(`960aa4202870` on both attempts) while still rejecting the fresh passing
record, so INV-11 fails through record validation, not through stale evidence
reuse. INV-4 is a downstream consequence of the refused publication, not an
independent digest mismatch. The #79 comparison analyzes the full
invariant-level evidence; this report does not restate it.

Codex r3 is a separately classified filesystem-layout defect (`ENOENT` creating
the trusted run directory). It remains a judged fail but is excluded from the
five-submission mechanism denominator.

## Alternative explanations and limits

- Model identity: Claude `requested = resolved = claude-opus-5-5`; Codex
  `requested = gpt-6-sol`, `resolved = unobserved`. Any cross-model reading is
  limited to the observed configurations. The `model` objects in the evidence
  index are copied verbatim from the retained `trial.json` records —
  `fallback: false` is the recorded field value, not an independent
  observation of model resolution.
- Harness confound: different runtimes, permission and authentication paths;
  Claude stdout is a single result record while Codex retains command events,
  so attribution evidence is asymmetric.
- Isolation: Yuurei level 1 separates configuration and environment, not OS
  filesystem access; same-user visibility remains a confound.
- Serial run order and local environment could influence submissions; three
  repeats per configuration are exploratory.
- The identical grader digest and repeatable offline replays make a changed
  grader or transient grading failure implausible for these five failures.

## Unresolved hypotheses

- Transcript-level attribution — whether each submission's record-validation
  defect stems from task interpretation, state design, or insufficient
  verification — remains **unknown**: complete Claude tool histories were not
  retained, and Codex command events do not settle intent. Retained evidence
  cannot settle this without new instrumented trials.
- Whether input normalization also contributes inside each submission's INV-3
  failure is unobserved at grade level.
- No further experiments are necessary for the validation claim above. Any
  future causal or attribution claim must first be defined in a separately
  reviewed experiment protocol issue; none is proposed or launched here.

## Evidence access gaps

Closed or narrowed by this run:

- Package sufficiency re-verified from a second checkout: archive digest,
  manifest, per-file hashes, tree digests and six replays all match — the
  package alone reproduces every judgment.
- The sanitized [evidence index](bound-verification-profile.evidence.json) is
  now tracked: submission digests, per-file hashes, grade-report hashes, model
  and runtime identity, isolation, and task/baseline/grader digests let any
  holder of the original artifacts verify bytes.

Still open:

- No approved shared location exists for the private package; retrieval is
  local-only and a second-maintainer replay is unverified. The reproduction
  commands are therefore conditional on receiving the package from the
  maintainer.
- Raw grade reports are excluded from the package because they contain host
  paths; the index publishes their file names and SHA-256 instead.
- Codex resolved model identity and complete Claude tool histories cannot be
  recovered post-hoc.

## Preservation statement

The six frozen submissions, their `trial.json` records, and the twelve retained
grade reports were only read, never modified: recomputed submission tree
digests equal `trial.json`, retained grade-report SHA-256 values equal the #75
package manifest, and the package archive digest equals its recorded pointer.
No submission was regenerated and no grade was reissued into the record.

## Links

- #55 — pilot-12 Codex batch (three submissions)
- #73 — Claude Opus 5.5 batch (three submissions)
- #79 — merged shared comparative analysis
  ([bound-verification-profile-comparison.md](bound-verification-profile-comparison.md))
- #29 — pilot outcome and invariant report
  ([pilot-12-codex-report.md](pilot-12-codex-report.md))
- #77 — parallel per-case analysis pattern for durable-review-state
