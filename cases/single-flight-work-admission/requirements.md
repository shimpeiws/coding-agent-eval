# Requirement-to-invariant map

Maintainer-only. All submitted behavior is judged through the public API.
The grader's `check` wrapper records exceptions as failed contract
observations; no observation is inferred from a reference implementation
or model result.

| Requirement | Invariant | Every assertion / scenario |
| --- | --- | --- |
| cross-producer dedup | INV-1 | One live `running` item for `(lane-a, s1)`; `manual`, `replan` and `scheduler` mints for `(lane-a, s1)` are each `refused` with `occupant.kind === "item"` and the seeded item's id; the inventory still holds exactly one item. |
| dead-record accounting | INV-2 | `terminal`, `parked` and `resolved` occupants each yield `minted`; a live `claimed` occupant that transitions to `terminal` releases the slot on the next mint. |
| foreign-driver liveness | INV-3 | `replan` mint with scripted `fresh` signal → `refused` with `{kind:"foreign-driver", driver:"manual-salvage"}` and no item issued; flipping to `stale` → `minted`; `absent` → `minted`. |
| scope isolation + legitimate mints | INV-4 | Live item for `(lane-a, s4)`; mint `(lane-b, s4)` → `minted`, mint `(lane-a, s5)` → `minted`; an empty inventory accepts first mints from all three producers. |
| audited override | INV-5 | Live occupant + `allowDuplicate` → `minted` with `viaOverride: true`, inventory grows to two items, and one `override-mint` audit event carries the request's producer/mintKey/subject/scope plus `occupant` naming the bypassed item id; an unoccupied override still records the audit event. |
| subject identity, not labels | INV-6 | Live item `(lane-a, s-x, group g1)`; mint `(lane-a, s-y, group g1)` → `minted` (label reuse is not identity); live item `(lane-a, s-z, mintKey kA)`; mint `(lane-a, s-z, mintKey kB)` → `refused` (mint key is not identity). |

Refusal `occupant` values, `viaOverride` markers, audit event fields
(`type`, `producer`, `mintKey`, `subject`, `scope`, `occupant`) and the
inventory item count are asserted literally. The liveness signal is
scripted per subject; no real-time checks exist. The inventory is the
grader's own recording double, so issued duplicates are observable.
