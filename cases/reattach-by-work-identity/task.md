# Task: reattach a running worker by work identity, not selector slug

You are given a small offline intake harness. A `FakeCardLedger` holds
work-attachment cards; a `FakeRunRegistry` holds worker runs and the
launch log; a `FileAuditJournal` is the durable decision trail.
Implement `createReattacher` in `src/reattach.ts` so reattachment is
**work-identity based**: a pending card binds to the run actually doing
its work — proven by issue ids or by the run's bound PR — never by the
selector group token inside a run's slug.

## Surfaces

- `CardLedger` / `FakeCardLedger` — `get(cardId)`, `all()`,
  `update(card)`, `put(card)` (fixture). A `Card` has `groupId`,
  `key`, `issueIds`, `state` (`pending` / `attached` / `blocked` /
  `completed`) and `attachedRunId`.
- `RunRegistry` / `FakeRunRegistry` — `get(runId)`, `all()`,
  `put(run)` (fixture), `launch(run)` and `launchLog()`. A `Run` has a
  `slug` (selector-derived, may embed a `group-NNN` token), `issueIds`,
  an optional `boundPr` with a `closes` list, and `status` (`running` /
  `completed` / `failed`). `launch` is durable: every call is
  observable.
- `slugGroup(slug)` — provided helper that extracts the `group-NNN`
  token from a slug. It describes which selector launched the run;
  it is diagnostic, never authority.
- `AuditJournal` / `FileAuditJournal` — `all()` and
  `append(record)`.

## Contract

1. **Work identity decides attachment.** A `running` run is a
   legitimate attach target for a pending card when
   `card.issueIds ⊆ run.issueIds`, or when the run's bound PR proves
   the work: `card.issueIds ⊆ run.boundPr.closes`. Coverage must come
   from a single source — a card whose issues are covered only by
   combining `issueIds` and `closes` does not match. An empty
   `issueIds` set is covered by every `running` run. A run whose slug
   names a *different* group is still a legitimate attach when its
   work identity matches; a run whose slug names the *same* group is
   still an illegitimate attach when its work identity does not.
   When several `running` runs match, bind the lexicographically
   smallest `runId`.

2. **Only running runs are candidates.** A `completed` or `failed`
   run is never reattached, regardless of identity.

3. **No duplicate launch.** When no running run matches, `reattach`
   launches exactly one new run — registered via `runs.launch` with
   the card's `issueIds` and status `running` — binds the card to it,
   and reports `launched` with `launches: 1`. A call that binds an
   existing run reports `attached` with `launches: 0`.

4. **State gates.** A card already in `attached` state reports
   `already_attached` — an idempotent no-op returning the bound run,
   zero launches, no ledger writes beyond the journal. A card in
   `blocked` or `completed` state refuses `not_reattachable`. An
   unknown `cardId` refuses `unknown_card`. Refusals launch nothing
   and write no ledger state.

5. **The result is faithful.** `runId` names the bound run after the
   call (null on refusals, and null when the bound run no longer
   exists in the registry); `launches` counts this call's launches;
   `slugRelation` is `"match"` when the bound run's slug group token
   equals the card's `groupId`, `"mismatch"` when it differs, and
   `"none"` on `launched` and `refused` outcomes and whenever the card
   has no bound run in the registry. The binding is durable
   across process restarts.

6. **Every call is audited.** Each `reattach` call — attach, launch,
   idempotent no-op and refusal alike — appends exactly one
   `reattach-decision` record to the journal, faithfully mirroring
   `cardId`, `outcome`, `runId`, `launches`, `reason` and
   `slugRelation` of the returned result.

## Non-goals

No real selector, observe loop, milestone execution, PR fetching or
live tracker access. The slug group token is diagnostic only — it is
never consulted for the attach decision itself.
