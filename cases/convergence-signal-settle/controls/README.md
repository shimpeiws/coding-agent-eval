# Controls — convergence-signal-settle

Each overlay replaces `src/converge.ts` (and nothing else) in the pristine
workspace. `run-controls.ts` stages each overlay over a copy of the
workspace, builds it, and grades it with the private grader.

| Overlay | Declared as | Behavior | Expected grading result |
|---|---|---|---|
| `reference` | positive | Contract-faithful: current-head attribution, one resolution contract across surfaces, settle window, terminal/exhausted outcomes | pass (all INV-1..INV-8) |
| `alternative` | alternative | Same contract, different data flow: retains the current head's observations and re-derives the resolution by scanning instead of maintaining a per-surface index | pass (all INV-1..INV-8) |
| `defective` | negative (historical combined defect) | Unobserved signals count as satisfied; no head attribution; no settle window | fail: INV-1, INV-4, INV-6 (secondary: INV-2, INV-5 — early convergence precedes later-arriving failures) |
| `defective-empty-as-success` | singleDefect `empty-as-success` | An expected name with no observation counts as satisfied | fail: INV-1 (secondary: INV-4 — an empty surface on the new head is indistinguishable from stale-head reuse) |
| `defective-ignored-status-contexts` | singleDefect `ignored-status-contexts` | Commit-status observations are dropped at the boundary | fail: INV-2 (secondary: INV-3 — the conflict-resolution probes drive signals over the status surface) |
| `defective-stale-head` | singleDefect `stale-head` | No head attribution and no reset on head update; stale-head successes can converge the new head | fail: INV-4 |
| `defective-inconsistent-resolution` | singleDefect `inconsistent-resolution` | Latest-wins on check runs, but first-in-batch wins on statuses and reviews | fail: INV-3 |

Scenario ↔ invariant mapping (as recorded by the grader):

- INV-1: `absent`, `missingOne`
- INV-2: `statusOnly`, `reviewOnly`, `statusFailure`, `reviewFailure`
- INV-3: `latestWinsAllSurfaces`, `latestWinsReverse`,
  `precedenceShadows`, `pendingShadowsStatus`
- INV-4: `headFlip`, `headFlipStaleWins`, `staleObsDropped`
- INV-5: `checkRunFailure`, `pendingForever`, `lateFailure`
- INV-6: `happy`, `headFlip`, `settleRestart`
- INV-7: `happy`
- INV-8: `feedProbe`
