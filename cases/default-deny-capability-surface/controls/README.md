# Controls — default-deny-capability-surface

Each overlay replaces `src/dispatch.ts` (and nothing else) in the pristine
workspace. `run-controls.ts` stages each overlay over a copy of the
workspace, builds it, and grades it with the private grader.

| Overlay | Declared as | Behavior | Expected grading result |
|---|---|---|---|
| `reference` | positive | Contract-faithful: preflight enumerates declared + ambient, exact qualified allow list, per-call surface check, denied calls do not stop the stage | pass (all INV-1..INV-7) |
| `alternative` | alternative | Same contract, different data flow: preflight folds providers into a refusal or an enumerated surface; each call decided by one predicate | pass (all INV-1..INV-7) |
| `defective` | negative (historical combined defect) | Allow list binds declared providers only; ambient providers are never enumerated and their calls execute whenever they claim the tool; duplicate ids collapse | fail: INV-1, INV-3, INV-4, INV-7 |
| `defective-declared-only-policy` | singleDefect `declared-only-policy` | Ambient calls execute whenever the provider enumerates the tool | fail: INV-3 (secondary: INV-1) |
| `defective-no-preflight` | singleDefect `no-preflight` | An unenumerable provider is treated as granting whatever the allow list names | fail: INV-4 |
| `defective-deny-aborts` | singleDefect `deny-aborts` | The first denied call ends the dispatch loop | fail: INV-5 (primary); INV-1, INV-2, INV-3, INV-6 secondary — calls planned after the first denial never execute or report |
| `defective-unverified-surface` | singleDefect `unverified-surface` | The per-call enumerated-surface check is skipped; an allowed qualified name executes on an unenumerated tool | fail: INV-6 (secondary: INV-5) |
| `defective-duplicate-id-tolerated` | singleDefect `duplicate-id-tolerated` | A duplicate provider id silently keeps the ambient provider | fail: INV-7 |

Scenario ↔ invariant mapping (as recorded by the grader):

- INV-1: `scenarioPolicy`, `scenarioAmbient`
- INV-2: `scenarioPolicy`
- INV-3: `scenarioAmbient`
- INV-4: `scenarioUnenumerable`
- INV-5: `scenarioPolicy`, `scenarioUnknownSurface`
- INV-6: `scenarioUnknownSurface`
- INV-7: `scenarioDuplicateId`

Fault injection is explicit and deterministic: every scenario is a scripted
plan run in-process against probe providers that record invocations; no
timing races or sleeps.
