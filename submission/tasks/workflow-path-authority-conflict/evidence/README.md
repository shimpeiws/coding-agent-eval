# Evidence — workflow-path-authority-conflict

Batch: frontier-24-i179. Source package: frontier-24-i179-evidence-v1.

All six frozen submission trees ship inside the package under evidence/submissions/; the maintainer-local source bundle (2,350 checksummed files) is not reviewer-accessible and is not needed for replay. The packaged grader is the frozen 0e851dc grader the recorded verdicts were judged under.

Packaged submissions ship under `submissions/`; recorded verdicts under
`verdicts/`. `MANIFEST.json` binds every trial to its recorded submission
and grader digests plus the sanitization applied for sharing.

## Verify

```bash
shasum -a 256 -c evidence/SHA256SUMS          # integrity of packaged evidence
../../tools/verify-evidence.sh workflow-path-authority-conflict   # regrade every frozen submission
```

## Trials

| Slot | Label | Arm | Recorded outcome | Failed invariants |
| --- | --- | --- | --- | --- |
| frontier-24-i179-workflow-path-authority-conflict-opus-5-5-r1 | trial-d788ff71d81b | opus-5-5 | pass | — |
| frontier-24-i179-workflow-path-authority-conflict-opus-5-5-r2 | trial-bce4862097c2 | opus-5-5 | pass | — |
| frontier-24-i179-workflow-path-authority-conflict-opus-5-5-r3 | trial-700ecafc4428 | opus-5-5 | pass | — |
| frontier-24-i179-workflow-path-authority-conflict-frontier-b-r1 | trial-3ebff46a1dfb | frontier-b | fail | INV-4 |
| frontier-24-i179-workflow-path-authority-conflict-frontier-b-r2 | trial-aa24f0907a45 | frontier-b | fail | INV-4 |
| frontier-24-i179-workflow-path-authority-conflict-frontier-b-r3 | trial-165be7c32b9b | frontier-b | pass | — |

Mechanism: Submissions exhaust the published six-call verify budget in pre-apply transient checks and report exhaustion with zero apply attempts (INV-4): two of three Codex trials never reach the bounded-repair phase the contract requires.
