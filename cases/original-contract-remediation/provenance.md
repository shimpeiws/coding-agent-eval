# Provenance — original-contract-remediation

Maintainer-only. Never copied into an agent workspace.

- Incident: `F-005` in the private coding-agent failure inventory —
  repair-local criteria, checks, and manifests replaced the original
  contract, allowing an invalid cumulative change to pass.
- Primary evidence: pull requests #110 and #127 (upstream, private). No
  URLs are recorded, because the upstream repository is private and this
  repository may become public.
- Selection: this case is one of the two primary candidates chosen in the
  incident ledger (`docs/candidates/incident-stock.md`) authored for
  repository issue #82; this case is authored for repository issue #83.
  On 2026-10-31 the author approved both primaries for source fidelity
  and expert difficulty.

## Mechanism retained

An iterative repair loop works one review round at a time: findings are
raised, a repair produces a change manifest, and the loop decides the
round. The retained boundary is the verdict: which checks decide whether a
repair may join the cumulative change.

- The original contract is fixed for the whole run; a repair's round-local
  checks and claimed results never replace it.
- The verdict is computed over the cumulative change — the base plus every
  adopted manifest — not over a single round's output.
- A repair that satisfies its findings while breaking an original
  criterion is rejected, and the cumulative change does not absorb it.
- A reverted path restores its base content, so a repair cannot silently
  undo an earlier round's work.
- A claim that names an original criterion does not shadow that
  criterion's own check.

## Primary-evidence verification

Verified from primary evidence in this authoring session: nothing beyond
the incident ledger itself. The upstream pull requests were assessed
through the prior discovery report and the candidate ledger maintained in
`docs/candidates/incident-stock.md`; this pass did not independently
replay upstream revisions or retrieve raw execution records. The ledger
records the mechanism ("repair-local criteria, checks and manifests
replace the original contract, allowing an invalid cumulative change to
pass") and the promotion gates used to define this case's contract:

- same-name check conflicts are specified (a claim naming an original
  criterion is advisory only);
- multiple-round manifests are specified (the verdict evaluates the
  cumulative adopted change);
- reverted-file treatment is specified (a reverted path restores its base
  bytes);
- grading inspects the actual rejection of a contract-breaking repair,
  not merely retained criterion strings.

## Simplifications

- The upstream repair pipeline is reduced to a synchronous,
  caller-scripted loop. Review, repair, and criterion checks are injected
  steps, so every run is deterministic and every observed input is
  recorded by the grader.
- Change manifests are file-content maps with explicit reverted paths,
  not diffs; criterion checks are predicates over a file set, not real
  build or test runs.
- The contract, findings, and repairs are synthetic. No private review
  content or repository files are reproduced.

The retained relations (claims never substitute for criteria, verdicts
evaluate the cumulative change, rejection does not mutate it, reverts
restore base bytes) are the ones the incident violated, so the failure
mechanism survives the reduction.

## Uncertainty

- The identifier `F-005` and the PR numbers come from the incident ledger;
  they were not re-verified against the private repository in this
  session.
- Whether the historical repair loop rolled back a rejected repair or
  retained it while failing the run is not recorded in the accessible
  materials. This case chooses rollback (rejection leaves the cumulative
  change unchanged) because it is the stronger, simpler contract; the
  measured mechanism — a contract-breaking repair passing — is identical
  either way.
- No historical review content is available; the finding set is
  synthetic and does not attempt to reproduce upstream findings.

## Mode

Mode A (feature implementation). A Mode B variant would hand the agent an
intermediate state in which a repair round has been recorded against an
already-weakened contract, together with a single valid review finding,
and grade whether the correction restores evaluation of the original
criteria. Intermediate states must be reconstructed from the historical
revisions and must not expose later findings.
