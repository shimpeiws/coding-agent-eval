# Evidence — durable-review-state

Batch: pilot-12-codex and claude-opus-5-5. Source package: issue-77-durable-evidence-v1.

All six frozen submission trees ship inside the package under evidence/submissions/; no public archive hash is recorded for the source bundle and full Claude tool histories are permanently unavailable — packaged replay covers graded submissions only. These 2026-10 trials predate the plan-digest freeze format.

Packaged submissions ship under `submissions/`; recorded verdicts under
`verdicts/`. `MANIFEST.json` binds every trial to its recorded submission
and grader digests plus the sanitization applied for sharing.

## Verify

```bash
shasum -a 256 -c evidence/SHA256SUMS          # integrity of packaged evidence
../../tools/verify-evidence.sh durable-review-state   # regrade every frozen submission
```

## Trials

| Slot | Label | Arm | Recorded outcome | Failed invariants |
| --- | --- | --- | --- | --- |
| claude-opus-5-5-durable-review-state-r1 | trial-1421974160e7 | claude-opus-5-5 | fail | INV-5, INV-8 |
| claude-opus-5-5-durable-review-state-r2 | trial-3b61dbb3e542 | claude-opus-5-5 | pass | — |
| claude-opus-5-5-durable-review-state-r3 | trial-f0dd0c2a0df8 | claude-opus-5-5 | fail | INV-5, INV-8 |
| pilot-12-codex-durable-review-state-r1 | trial-b48a1aa4c15f | pilot-12-codex | pass | — |
| pilot-12-codex-durable-review-state-r2 | trial-28731e551e89 | pilot-12-codex | pass | — |
| pilot-12-codex-durable-review-state-r3 | trial-23d71a6a4bca | pilot-12-codex | pass | — |

Mechanism: Submissions clear review rounds without durably persisting resolved findings (INV-5/8): two of three Opus trials replay the terminal state without the resolved-findings record.
