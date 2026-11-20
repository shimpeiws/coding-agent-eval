# Controls — durable-profile-recovery-consumption

Each control overlays `src/dispatch.ts` on the workspace. `reference`
and `alternative` must pass every invariant; `defective` and the
`defective-*` overlays must fail exactly the invariants listed.

| Control | Expected outcome | Why it exists |
| --- | --- | --- |
| `reference` | all invariants pass | Known-correct implementation: validate → capacity → spawn → mark consumed, so consumption is paired with a launch that really happened. |
| `alternative` | all invariants pass | Structurally independent correct persistence design: a plan-first pass resolves every item against the ledger and a second pass runs capacity checks, spawns, and an immediate per-launch commit. |
| `defective` | `INV-1`, `INV-2`, `INV-6` fail | The incident shape: a validated intent is consumed at admission — before the capacity gate and before the launch — so deferral and launch failure both burn the approval. |
| `defective-defer-consume` | `INV-1`, `INV-6` fail | Consumption happens on the deferral path only: a deferred item's intent is spent even though no worker launched. |
| `defective-launch-consume` | `INV-2` fails | Consumption happens before the spawn call: a thrown launch leaves the approval spent. |
| `defective-no-binding` | `INV-4` fails | The approval's profile identity binding is never checked, so an intent approved for one profile launches work for another. |
| `defective-reusable` | `INV-1`, `INV-2`, `INV-3`, `INV-6` fail | Consumption is never persisted, so one approval can launch any number of workers. |
| `defective-refuse-on-full` | `INV-1`, `INV-6` fail | Full capacity is reported as a refusal instead of a deferral, so retryable work reads as permanently rejected. |
| `defective-ordinary-gated` | `INV-5` fails | Recovery rules leak into ordinary work: every item must carry an intent, so ordinary work is refused. |
