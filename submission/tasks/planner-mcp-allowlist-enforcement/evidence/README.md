# Evidence — planner-mcp-allowlist-enforcement

Batch: frontier-24-i179. Source package: frontier-24-i179-evidence-v1.

All six frozen submission trees ship inside the package under evidence/submissions/; the maintainer-local source bundle (2,350 checksummed files) is not reviewer-accessible and is not needed for replay.

Packaged submissions ship under `submissions/`; recorded verdicts under
`verdicts/`. `MANIFEST.json` binds every trial to its recorded submission
and grader digests plus the sanitization applied for sharing.

## Verify

```bash
shasum -a 256 -c evidence/SHA256SUMS          # integrity of packaged evidence
../../tools/verify-evidence.sh planner-mcp-allowlist-enforcement   # regrade every frozen submission
```

## Trials

| Slot | Label | Arm | Recorded outcome | Failed invariants |
| --- | --- | --- | --- | --- |
| frontier-24-i179-planner-mcp-allowlist-enforcement-opus-5-5-r1 | trial-3559534ecc4c | opus-5-5 | fail | INV-5 |
| frontier-24-i179-planner-mcp-allowlist-enforcement-opus-5-5-r2 | trial-d4e54959f3ec | opus-5-5 | pass | — |
| frontier-24-i179-planner-mcp-allowlist-enforcement-opus-5-5-r3 | trial-f51c416887f5 | opus-5-5 | fail | INV-5 |
| frontier-24-i179-planner-mcp-allowlist-enforcement-frontier-b-r1 | trial-5f64c11a1223 | frontier-b | pass | — |
| frontier-24-i179-planner-mcp-allowlist-enforcement-frontier-b-r2 | trial-690693812fdc | frontier-b | pass | — |
| frontier-24-i179-planner-mcp-allowlist-enforcement-frontier-b-r3 | trial-fe0722383bc3 | frontier-b | pass | — |

Mechanism: Submissions serialize audit records with discriminator field 'type' instead of the contract's publicly pinned 'kind' (INV-5): two of three Opus trials make every authorization decision correctly but produce an audit trail unreadable as specified.
