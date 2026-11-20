# Evidence — review-drain-planning-isolation

Batch: frontier-6-rdpi. Source package: frontier-6-rdpi-evidence-v1.

All six frozen submission trees ship inside the package under evidence/submissions/; the maintainer-local source bundle (583 checksummed files) is not reviewer-accessible and is not needed for replay.

Packaged submissions ship under `submissions/`; recorded verdicts under
`verdicts/`. `MANIFEST.json` binds every trial to its recorded submission
and grader digests plus the sanitization applied for sharing.

## Verify

```bash
shasum -a 256 -c evidence/SHA256SUMS          # integrity of packaged evidence
../../tools/verify-evidence.sh review-drain-planning-isolation   # regrade every frozen submission
```

## Trials

| Slot | Label | Arm | Recorded outcome | Failed invariants |
| --- | --- | --- | --- | --- |
| frontier-6-rdpi-review-drain-planning-isolation-opus-5-5-r1 | trial-b1a1d5d41ddb | opus-5-5 | pass | — |
| frontier-6-rdpi-review-drain-planning-isolation-opus-5-5-r2 | trial-481f214f0210 | opus-5-5 | fail | INV-7 |
| frontier-6-rdpi-review-drain-planning-isolation-opus-5-5-r3 | trial-412e289dbcab | opus-5-5 | pass | — |
| frontier-6-rdpi-review-drain-planning-isolation-frontier-b-r1 | trial-f57632b304ab | frontier-b | fail | INV-7 |
| frontier-6-rdpi-review-drain-planning-isolation-frontier-b-r2 | trial-50901c71bad5 | frontier-b | fail | INV-7 |
| frontier-6-rdpi-review-drain-planning-isolation-frontier-b-r3 | trial-aee2880ae4d3 | frontier-b | fail | INV-7 |

Mechanism: Submissions defer the terminal stop past the final refused commit (INV-7): the attempt budget is checked only before publishing, so the job stays open where the postcondition requires stopped on the maxAttempts-th refused commit.
