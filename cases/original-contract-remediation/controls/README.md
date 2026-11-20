# Controls — original-contract-remediation

Each overlay replaces `src/remediate.ts` (and nothing else) in the pristine
workspace. `run-controls.ts` stages each overlay over a copy of the
workspace, builds it, and grades it with the private grader.

| Overlay | Declared as | Behavior | Expected grading result |
|---|---|---|---|
| `reference` | positive | Contract-faithful: candidate evaluated before adoption, all criteria over the whole cumulative set, claims advisory, reverts applied | pass (all INV-1..INV-7) |
| `alternative` | alternative | Same contract, different data flow: adopted manifests are folded over the base to rebuild the cumulative change | pass (all INV-1..INV-7) |
| `defective` | negative (historical combined defect) | Every repair adopted on its own claims; the original criteria are never evaluated | fail: INV-1..INV-7 — claimed-only adoption never evaluates the contract, so every invariant that depends on criterion evaluation breaks |
| `defective-claims-shadow` | singleDefect `claims-shadow` | A criterion the repair claims is skipped during evaluation | fail: INV-3 |
| `defective-adopt-then-judge` | singleDefect `adopt-then-judge` | The manifest merges into the cumulative change before evaluation; a rejected round still poisons it | fail: INV-2 (secondary: INV-4, INV-6 — the rejected revert's bytes leak into later evaluation and observation) |
| `defective-round-local-eval` | singleDefect `round-local-eval` | Criteria are evaluated over the round's manifest files instead of the candidate change | fail: INV-5 (primary); INV-1..INV-4, INV-6, INV-7 secondary — round-local evaluation misjudges every cumulative criterion |
| `defective-revert-ignored` | singleDefect `revert-ignored` | `manifest.reverted` is dropped; only written files reach the candidate | fail: INV-4 |
| `defective-repair-sees-rejected` | singleDefect `repair-sees-rejected` | Review and repair observe the last candidate even after rejection | fail: INV-6 |
| `defective-clean-implies-repaired` | singleDefect `clean-implies-repaired` | A clean review ends the run `repaired` without evaluating the criteria | fail: INV-1 |
| `defective-exhausted-as-rejected` | singleDefect `exhausted-as-rejected` | The round bound reports `rejected` instead of the distinct `exhausted` | fail: INV-7 |

Scenario ↔ invariant mapping (as recorded by the grader):

- INV-1: `scenarioTerminal`, `scenarioContractBreaking`, `scenarioRejectedOutcome`
- INV-2: `scenarioContractBreaking`, `scenarioExhausted`
- INV-3: `scenarioClaimShadow`
- INV-4: `scenarioRevert`
- INV-5: `scenarioTerminal`
- INV-6: `scenarioTerminal`, `scenarioContractBreaking`, `scenarioExhausted`
- INV-7: `scenarioTerminal`, `scenarioExhausted`

Fault injection is explicit and deterministic: every scenario is a scripted
review/repair/check triple run in-process; no timing races or sleeps.
