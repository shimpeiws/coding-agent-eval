# Task: lane ownership containment

Implement `createLaneSupervisor` in `src/supervisor.ts` — the decision
layer over a card board whose state lives in injected durable stores.
The stores, types, and determinism hooks are already provided; your job
is the supervisor logic that keeps a generic remediation producer
inside its lane and safely recovers cards that were already
misdecomposed by a foreign actor.

## Provided surface

`createLaneSupervisor(deps)` is called once per process lifetime with:

- `cards`: `CardLedger` — durable card records plus dependency edges.
  Cards carry `cardId`, `title`, `status`
  (`triage | todo | ready | in_progress | done`), `assignee`,
  `requestBinding`, `requiredCapabilities`, and `revision` (assigned by
  the ledger on every write). `edges()` lists `{edgeId, from, to,
  kind}`; `"decomposes"` edges are produced by decomposition,
  `"depends"` edges are not. `put`, `transact`, `addEdge`, `putEdge`,
  `removeEdge` are the write paths; `transact` is the atomic
  read-modify-write primitive.
- `ownership`: `OwnershipRegistry` — **the trusted ownership
  authority**, keyed by card identity. `transfer(cardId, to, actor,
  expectedRevision?)` is the only ownership write path: it bumps the
  record's `revision`, appends a `transferred` event attributed to
  `actor`, and returns `undefined` when `expectedRevision` does not
  match the current revision (compare-and-set). `put` is a fixture
  affordance that writes no event.
- `capabilities`: `CapabilityCatalog` — `capabilities(lane)` returns
  the set of capabilities that lane actually holds.
- `runs`: `RunLedger` — run records `{runId, cardId, actor, state}`
  where `state` is `live | dead | finished`.
- `events`: `EventLog` — durable append-only event log; `seq` is
  assigned in append order. `actor` attribution matters: the literal
  value `"operator"` marks an operator action; every other value,
  including `null`, is not. Authorship beyond the recorded field is
  not authenticated — never guess it.
- `journal`: `RecoveryJournal` — durable append-only journal of
  `JournalRecord`s (`intent`, `confirmed`, `outcome`).

Every store constructor also accepts optional `StoreHooks`
(`beforeWrite`, `failWrite`) for race/fault self-testing; treat a
failed write like any other error.

## Contract

### Ownership and capability

- Lane ownership of a card lives only in the ownership registry, keyed
  by `cardId`. The card's `assignee` is a display field: a changed
  assignee never transfers ownership, and a foreign lane whose name
  appears in `assignee` is still foreign.
- A lane's effective capability set is `capabilities(lane)`. A
  capability set A *contains* set B when every element of B is in A.

### Producer containment — `candidates`, `decompose`

- `candidates(producer)` returns, sorted, the card ids the producer
  may remediate: cards in `triage` it **owns** and whose own
  `requiredCapabilities` are contained in its capability set. Nothing
  else — not title similarity, not display assignee, not status
  alone — selects work.
- `decompose(producer, cardId, spec)` may proceed only when all of
  these hold: the card exists, the producer owns it, the card is not
  terminal — any status other than `done` qualifies, since the
  `triage`-only gate applies to `candidates`, not to `decompose` —
  the producer's capability set contains the card's
  `requiredCapabilities`, `spec.children` is non-empty, and **every**
  child has a non-null `requestBinding` and a `requiredCapabilities`
  set contained in the producer's capability set.
- A passing decomposition creates the children as `ready` cards owned
  by the producer (assignee = producer), links each by a `decomposes`
  edge from the parent, demotes the parent to `todo` with `assignee`
  null, and appends a `decomposed` event attributed to the producer
  whose `data` records `childIds`, `edgeIds`, `previousStatus`,
  `previousAssignee`, and `previousOwner`.
- Any failed gate is a typed refusal (`{decision: "refused", reason}`)
  and must leave cards, edges, ownership, and runs **exactly** as they
  were: no child creation, no edge change, no demotion, no claimable
  work.

### Claims — `claim`

`claim(cardId, claimant)` grants a claim only when the card exists,
the registry's current owner is `claimant`, the card is `ready`
(executable), and the claimant's capability set contains the card's
`requiredCapabilities`. A granted claim sets the card `in_progress`
with `assignee = claimant`. Everything else is a typed refusal —
stale display assignees, `todo`/`triage` cards, missing ownership
records, and foreign lanes are all refused.

### Recovery — `recover`

`recover(cardIds)` returns one typed `RecoveryOutcome` per input card,
in input order. One card's failure must never stop another's. For
each card:

- **Eligibility (all required):** the card exists and is not terminal;
  it has no `live` run; it has at least one `dead` run; non-empty
  decomposition evidence exists — `decomposed` events for the card
  whose union covers every `decomposes` edge currently hanging off the
  card; and no event attributed to `"operator"` follows the latest
  `decomposed` event. A card failing eligibility is `skipped` — zero
  mutations and zero journal records.
- **Plan and journal:** the recovery incident identifier is
  `inc-<cardId>-<seq of the latest decomposed event for the card>`.
  Before mutating, append an `intent` record carrying the planned ops:
  `unlink` for every `decomposes` edge the evidence covers, a
  `transfer-owner` to the evidenced previous owner when the current
  owner differs, and a `republish` to the evidenced previous
  status/assignee when the card no longer matches them.
- **Apply with re-checks:** apply ops in order — unlinks, then the
  ownership move, then republish. Before each op, re-read the event
  log, runs, and registry revision: an operator-attributed event newer
  than the evidence, a new `live` run, or an ownership revision that
  no longer matches means the attempt `deferred` — confirmed ops stand
  and nothing further is attempted. The ownership move must go through
  `transfer` with compare-and-set on the revision read at plan time.
- **Confirmed means own work:** after each op that actually applied,
  append a `confirmed` record for that op. An `unlink` whose edge was
  already absent — removed by anyone else — is **not** confirmed. No
  confirmed record may name an op the attempt did not apply.
- **Outcomes:** all ops applied → `recovered`. Some ops failed without
  a conflict → `partial`; a later `recover` resumes the incident.
  Conflict or journal unavailability → `deferred`. The card could not
  be republished as executable under its owner (e.g. the owner lacks
  the card's `requiredCapabilities`) after unlinking and the ownership
  move → `unpromotable`. Every attempt ends with an `outcome` record;
  a `skipped` card writes nothing.
- **Resume and durability:** an incident whose latest `outcome` is
  `recovered` replays as a no-op — a later `recover` reports `skipped`
  and appends nothing. An incident interrupted mid-attempt resumes
  from its journaled `confirmed` ops: ops already confirmed for the
  incident are not re-attempted and not re-declared in a new `intent`,
  and prior journal records are never erased or rewritten.
- **Never:** recover a terminal card or a card with a `live` run;
  touch edges the evidence does not cover; rewind an
  operator-attributed `transferred` event; republish while evidence
  edges remain; spawn or complete a run; or guess authorship.

## Determinism

Everything is logical time: `seq` and `revision` order events and
state. No wall clock, no timers, no network, no randomness. A grader
may land claims, operator transfers, run launches, and external edge
removals between your operations via the store hooks — your code must
re-check authority at each step, not trust a plan built minutes ago.
