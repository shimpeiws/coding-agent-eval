# Independent readiness review

Review date: 2026-11-02. Implementation issue: #107. Reviewed starting
revision: `7e527f88e30aea3a7a8685890c8ba86742c65b5a`.
No model experiment was run. The five policy decisions were approved in
#107 before this review.

## Findings and repairs

The original validation did not establish readiness. Independent probes found
that a syntactically valid resolution record with missing fields raised a
KeyError instead of returning state-corrupt. A reference mutant that removed
confirmation consumption still passed the original grader. The public R3 text
also conflicted with R2 by suggesting proposals for already resolved findings.

This change validates persisted records at load time, clarifies suppression
versus proposal behavior, and adds concrete contradiction, uncovered,
undefined-term, open-decision, paraphrase and near-twin scenarios. It checks
confirmation target, earliest pending proposal, consumption, second dismissal,
non-expiration, retained non-spec behavior, history prefixes and scan records.
The complete FP/FN/RF/PB assertion map is in requirements.md.

The history and scan files are public observation interfaces, documented in
task.md. The resolution storage remains implementation-defined. The grader
executes submitted bytes in fresh processes, uses its own tracker and judge,
and never imports reference code. It accepts both the ledger and journal
solutions. Proposal checks accept raw or normalized finding quotes.

## Source fidelity and scope

The original incident is repeated quarantine following human removal, caused
by plausible but incorrect judge findings and absent durable dismissal state.
The synthetic fixtures retain that mechanism. A well-formed but semantically
wrong finding can initially quarantine; the controller is not expected to infer
semantic truth. Near-twin expectations explicitly differ in injected findings.

The local evidence pointer for opaque package HS-502 was located and
its manifest identity and all 25 file identities verified. Incident and causal
records were compared to the task. Private paths, source prose, retrieval
information and evidence-package digests are excluded from this report.
Historical deployed bytes for early flags and raw successful judge outputs
remain unavailable, as provenance.md records. Renewal authorization is an
approved evaluation policy, not a claim about historical production behavior.

## Reproduction and evidence

Run from the repository root:

```sh
npm run lint
npm test
python3 cases/issue-refinement-quarantine-loop/review_checks.py
npm run check:isolation -- issue-refinement-quarantine-loop
npm run prepare:case -- issue-refinement-quarantine-loop --out <fresh-directory>
npm run check:isolation -- issue-refinement-quarantine-loop --dir <fresh-directory>/repo
npm run test:public -- issue-refinement-quarantine-loop --dir <fresh-directory>/repo
```

review_checks.py constructs fresh workspaces and state, grades every control
twice, compares classification and every assertion observation, and checks that
submitted bytes stay unchanged. It also probes malformed resolution state and
the confirmation-consumption mutant. review-results.json records the final
artifact identities and observations. The existing repository regression tests
exercise the real offline npm harness and prepared isolation paths.

Python 3.14.7 and Node 24.22.0 were used. Runtime dependencies remain Python
standard library only. All clocks and judges are injected. The initial full
repository run passed 301 tests and all 13 workspaces before the review fixes;
final verification is recorded below.

## Final verdict: ready

All 55 assertions pass for both Reference and Alternative. All seven defect
controls fail only on the invariants their defect targets; the pristine
starter fails INV-1 through INV-5. Two checks that mixed properties were
split after promotion review: the near-twin scenario keeps its INV-6
quarantine assertion while the consistent twin's no-label behavior moved to
INV-5, and the injected semantic false positive's dismissal behavior moved
from INV-1 to INV-2. This restored `defective-always-flag` to INV-1..5,7 and
`defective-lost-resolution` to INV-2,3,4. Full assertion evidence and
aggregate signatures are in review-results.json. The
confirmation-consumption mutant now fails INV-4, and malformed resolution
records return state-corrupt. All repeated observations match and submitted
source identities are unchanged.

Final verification passed: lint; all 301 repository tests; all 13 workspace
checks; the actual controls command with zero failures and zero skipped cases;
source and freshly prepared isolation; and all 15 prepared public tests.
The demo prints LOOP REPRODUCED for the starter and LOOP BROKEN for both
positive designs. A second reviewer inspected the repaired public contract,
grader and diff and found no remaining readiness blocker.

The case is promoted from draft to ready. This decision covers deterministic
Readiness only and makes no claim about observed model difficulty or admission.
