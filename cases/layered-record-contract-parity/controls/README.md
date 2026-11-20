# Maintainer controls

All overlays replace `src/gate.ts` on a fresh public workspace (the
alternative also adds `src/real-gate.ts` and `src/sim-gate.ts`). None is an
agent submission or historical measurement. The grader never imports these
files while judging submitted code.

| Control | Strategy / deliberate defect | Expected failed invariants |
| --- | --- | --- |
| reference | One canonical interpreter shared by both paths; gzip decoding before digest | none |
| alternative | Two independent adapters in `real-gate.ts`/`sim-gate.ts` satisfying the same contract | none |
| defective | Simulated path hashes the stored representation — the gzip container — instead of the decoded patch content | INV-3 |
| defective-agree-wrong | Both paths share the container-hash bug; the routes agree on the same incorrect value | INV-3 |
| defective-falsy-code | Real path validates only truthy refusal codes; falsy codes slip through as `refused:<value>` | INV-2 |
| defective-profile-first | Real path evaluates the profile gate before the clearance check; a removed profile traps a valid clearance | INV-4 |
| defective-pending-halt | Absent and pending records halt as malformed on both paths | INV-1, INV-4, INV-6 |
| defective-no-verify | Cleared records resume on the declared digest without re-verifying stored bytes | INV-3, INV-4, INV-5 |

`defective` reproduces the committed half of the source drift (the simulated
path hashing a different byte string than the real path). `defective-agree-wrong`
is the grading-design control the issue demands: both routes agree, yet the
literal expectation still fails. `defective-falsy-code` and
`defective-profile-first` reproduce the pre-commit boundary and ordering
defects, each planted on the real path only, matching how the typed layer
rejected what the shell layer passed.

The targeted root integration test pins these signatures, the unimplemented
starter's judged failure on all six invariants, public tests for both correct
designs and clean reference replay. `npm run controls` skips the case while
`case.json` remains `draft`.
