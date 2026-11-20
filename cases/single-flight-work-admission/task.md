# Task: enforce single-flight admission of work items

Implement `mint(request, ports)` in `src/admit.ts`, keeping the public
types and exports intact. Each call admits — or refuses — one work-item
mint for a subject. Requests arrive from any producer (`scheduler`,
`manual`, `replan`); the admission rule is identical on every path.

Inputs have nonempty `subject`, `scope`, `mintKey` and a declared
producer. No behavior for malformed inputs is required.

## Occupancy

A subject's slot is judged per `(scope, subject)`:

- A prior work item **occupies** the slot only when it has the same
  subject, the same scope, and a **live** status — `claimed` or
  `running`. Items in `parked`, `resolved` or `terminal` status are dead
  weight and never occupy.
- Occupancy matches by `subject` identity only. The `group` label and
  the `mintKey` are not identities: a different `mintKey` must still see
  the occupant, and an equal `group` must never make a different subject
  look occupied.
- Items for other subjects or other scopes never consume the slot.

## Liveness evidence

`ports.liveness(subject)` reports foreign-driver evidence — work
driving the subject outside this inventory. A `fresh` signal means a
live foreign driver owns the subject; `stale` or `absent` provide no
evidence.

## Decision order

1. If `request.allowDuplicate` is true, mint through
   `ports.inventory.issue`, record an `audit` event of type
   `"override-mint"` carrying the request's `producer`, `mintKey`,
   `subject`, `scope` and — when a would-be occupant existed — its
   identity under `occupant`, and return
   `{decision: "minted", item, viaOverride: true}`. The audit is
   recorded on every override mint, occupied slot or not.
2. Otherwise, if a live inventory item occupies `(scope, subject)`,
   return `{decision: "refused", occupant: {kind: "item", itemId}}`
   naming that item's identity. When several live items occupy, any one
   of their ids is a correct occupant.
3. Otherwise, if `ports.liveness(subject)` is `fresh`, return
   `{decision: "refused", occupant: {kind: "foreign-driver", driver}}`
   naming the reported driver.
4. Otherwise mint through `ports.inventory.issue` and return
   `{decision: "minted", item}`.

A legitimate first mint must always succeed: refusing a subject with no
live occupant and no fresh foreign evidence is a defect.

## Constraints and commands

- Keep `src/index.ts`'s public API. No external services or runtime dependencies.
- Use only `ports` for inventory, liveness and audit; no global state.
- `npm test` builds and runs the provided component/API smoke tests. They
  pass on the starter and do not verify that this feature is implemented.
- `npm run lint` typechecks the workspace.
