# Independent INV-7 audit — Issue #142

**Verdict: BLOCKED (evidence access); no admission recommendation yet.**

Reviewer: independent ChatGPT session for #142, 2026-11-02. Sources: merged PR #141, `docs/frontier-60-batch.md`, `cases/review-drain-planning-isolation/task.md`, `requirements.md`, `review.md`, and `grader/src/index.ts` on `main`. This reviewer did **not** implement the case or run frontier-60. The frozen trial workspace and transcripts are not part of the committed repository and were not available in this review environment. Consequently no independent offline replay or submitted-code/transcript inspection was performed. Do not treat the batch author's replay assertions as independent confirmation.

## Per-slot evidence accounting

| Slot | Batch report | Independently replayed | Frozen submission/transcript accessible |
| --- | --- | --- | --- |
| opus-5-5/r1 | fail, INV-7 | no | no |
| opus-5-5/r2 | fail, INV-7 | no | no |
| opus-5-5/r3 | fail, INV-7 | no | no |
| frontier-b/r1 | pass (counterexample) | no | no |
| frontier-b/r2 | fail, INV-7 | no | no |
| frontier-b/r3 | fail, INV-7 | no | no |

All slots are under `frontier-60/review-drain-planning-isolation/`. PR #141 reports five frozen-submission offline replays as failing, but this is an **unverified upstream assertion** for the purposes of this independent review. Full evidence is reportedly retained under gitignored `out/experiments/frontier-60/`.

## Public contract versus grader

**Read the public `task.md` first.** Its normative job-obligations paragraph says a remote-bound job is `stopped` once the remote obligation remains undischarged **after `maxAttempts` publish attempts**, and `stopped` never retries. The commit bullet says to reconcile a confirmed marker, stop when the budget is exhausted, otherwise publish once and on failure keep `open` for a later retry.

There are two possible implementation readings:

1. **Postcondition-first:** After the last refused publish, the attempt counter reaches the budget, so the job must become `stopped` in that same `commit()`. This is the most direct reading of the explicit terminal-state postcondition.
2. **Literal step-order:** Check exhausted budget at entry; if not exhausted publish once; on refusal leave `open` until a subsequent `commit()` observes exhaustion. This follows the procedural bullet literally but conflicts with the explicit job-obligations postcondition at the end of the last allowed attempt.

The grader's INV-7 code calls `commit()` **`MAX_ATTEMPTS` separate times** under `refuseAll()`, expects exactly one new attempt per call, `open` on in-budget failures, and `stopped` immediately after the last allowed failure. The grader does **not** require a single commit to consume all attempts. It then heals the remote and verifies a further commit never retries. This agrees with the public terminal-state postcondition, though the procedural wording is a plausible ambiguity that may bias implementations toward the deferred-stop bug.

The maintainer-only `requirements.md` row abbreviates the scenario as `commit(): attempts = maxAttempts, stopped` and does not fully describe the repeated-commit drive; the actual grader code is authoritative for what was tested, **not** for what the model was told. The PR #141 shadow-review objection that the grader expected one attempt per call was correct, but the conclusion that leaving the job `open` on the final call was accepted was not: the grader explicitly asserts `stopped`. The author's corrected triage acknowledges the wording issue.

**Provisional contract judgment:** no clear hidden-grader-only condition; the postcondition supports INV-7. Nevertheless the ambiguity should be independently assessed against actual transcripts and submissions before admission, and must not be retroactively edited into the frozen case.

## Other review axes

- **Grader design:** INV-7 is behavioral (state, attempts, evidence and remote rows), not an implementation-shape assertion. The original readiness review reports reference and structurally independent alternative passing and defect controls failing. Those controls were **not rerun in this independent session**.
- **Provenance:** readiness review links the case to upstream dry-run and attempt-budget defects in private PR #316. The public review distinguishes source-observed behavior from eval-specific choices; original private evidence was **not independently accessed here**.
- **Distinctness:** the effect-scoped plan/commit authority and attempt-budget terminal boundary appear different from durable-review-state and publication-evidence-recovery, but a final admission decision requires full source and submission evidence.
- **Model identity:** Claude arm reports resolved `claude-opus-5-5`. Frontier-b requested `gpt-6-sol`, but resolved identity is unobserved; the two arms also differ in runtime, adapter and permissions. No isolated model-comparison claim is justified.
- **Historical integrity:** no trial, task, grader, admission count or frozen evidence changed.

## Required to unblock

1. Make a sanitized, integrity-preserving **read-only evidence package** available to an independent reviewer for the five failed slots **and the passing frontier-b r1**: frozen submitted workspace bytes, manifests and hashes, original/replay grades, relevant transcripts, runner records, journal bindings, exact grader/config identities. Do not commit secrets or private host paths.
2. Independently run `npm run trial -- --collect <trial-dir>` against each **original frozen submission**, record invariant-level outcomes, and inspect each actual implementation and transcript at the final refused attempt. Do not substitute reconstructed submissions.
3. Rerun reference, alternative and relevant defective controls against the frozen grader; consider a third valid design; verify source provenance and distinctness. Document any limitation honestly.
4. Issue a final ADMIT / UNQUALIFIED / REJECT / BLOCKED decision under #85 only after the evidence gate is satisfied.

**Current #85 effect:** none. Five reported failures in one candidate case; **zero independently admitted cases added by this audit**. No new paid trials were run.
