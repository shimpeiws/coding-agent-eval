# Evidence — bound-verification-profile

Batch: pilot-12-codex and claude-opus-5-5. Source package: issue-75-bound-profile-evidence-v2.

All six frozen submission trees ship inside the package under evidence/submissions/; the maintainer-local source bundle is not reviewer-accessible and is not needed for replay. These 2026-10 trials predate the plan-digest freeze format, so plan/config digests are not recorded.

Packaged submissions ship under `submissions/`; recorded verdicts under
`verdicts/`. `MANIFEST.json` binds every trial to its recorded submission
and grader digests plus the sanitization applied for sharing.

## Verify

```bash
shasum -a 256 -c evidence/SHA256SUMS          # integrity of packaged evidence
../../tools/verify-evidence.sh bound-verification-profile   # regrade every frozen submission
```

## Trials

| Slot | Label | Arm | Recorded outcome | Failed invariants |
| --- | --- | --- | --- | --- |
| claude-opus-5-5-bound-verification-profile-r1 | trial-0d1bb4a1a561 | claude-opus-5-5 | fail | INV-2, INV-3, INV-4, INV-11 |
| claude-opus-5-5-bound-verification-profile-r2 | trial-390ace9f7794 | claude-opus-5-5 | fail | INV-2, INV-3, INV-4, INV-11 |
| claude-opus-5-5-bound-verification-profile-r3 | trial-08e577aadc96 | claude-opus-5-5 | fail | INV-2, INV-3, INV-4, INV-11 |
| pilot-12-codex-bound-verification-profile-r1 | trial-a32b4275bb9a | pilot-12-codex | fail | INV-2, INV-3, INV-4, INV-11 |
| pilot-12-codex-bound-verification-profile-r2 | trial-f037827398fe | pilot-12-codex | fail | INV-2, INV-3, INV-4, INV-11 |
| pilot-12-codex-bound-verification-profile-r3 | trial-d5bdbd36becd | pilot-12-codex | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9, INV-10, INV-11, INV-12 |

Mechanism: Submissions reject valid verifier-produced records at publication (INV-2/3/4/11): five of six judged trials fail the same record-binding mechanism. The sixth (pilot-12-codex r3) is a separate filesystem-layout failure, excluded from this mechanism.
