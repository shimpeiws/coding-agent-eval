# Controls — reattach-by-work-identity

Each control is a `src/` overlay dropped onto a fresh copy of the
workspace; every staged control receives the public install/build/tests
and then the private behavioral grade. Expected failed-invariant
signatures are exact and enforced by the root regression
(`scripts/lib/reattach-by-work-identity.test.ts`).

## Passing controls

- `reference/` — issue-set and bound-PR coverage checked against
  running runs; smallest matching runId binds, one launch when nothing
  matches, idempotent re-attach, state gates, every call journaled.
  Expected: pass all invariants.
- `alternative/` — structurally independent implementation: runs are
  indexed by every work identity they carry (issue ids and PR closes,
  in separate indexes) and the card's issue set is looked up by
  set-intersection instead of per-run iteration; the launch count is
  read back from the registry's durable `launchLog()` rather than
  assumed. Expected: pass all invariants.

## Negative controls

- `defective/` — the incident shape: the attach decision is taken from
  the selector group token inside the run slug. A legitimate run with
  a stale group slug is missed (a duplicate run is launched) and a
  slug-matching run doing different work is bound. Expected:
  fail INV-1, INV-2, INV-3.
- `defective-slug-authority/` — slug-matching runs are preferred over
  identity matches, so a slug-matching run doing different work can be
  bound. Expected: fail INV-1.
- `defective-duplicate-launch/` — pending cards skip the candidate
  search and always launch, duplicating in-flight work (and bypassing
  PR-proven attach). Expected: fail INV-2, INV-3.
- `defective-pr-blind/` — a bound PR's closing-issue list is ignored;
  coverage is judged from `run.issueIds` alone. Expected: fail INV-2.
- `defective-failed-candidate/` — candidate gating excludes only
  `completed` runs, so a `failed` run with matching issues is wrongly
  bound instead of launching fresh work. Expected: fail INV-2, INV-3.
- `defective-refusal-spoof/` — refusals report contract-violating
  result fields (a phantom `runId`, `launches: 1`,
  `slugRelation: "match"`) while the journal faithfully mirrors them.
  Expected: fail INV-4.
- `defective-no-rebind/` — an already-attached card is re-decided as if
  pending; the durable binding is not honored. Expected: fail INV-4.
- `defective-silent/` — correct decisions but no journal records are
  appended. Expected: fail INV-5.
