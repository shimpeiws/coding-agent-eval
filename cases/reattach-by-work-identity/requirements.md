# Requirement → scenario map — reattach-by-work-identity

Public requirements are the numbered contract clauses in `task.md`.
Scenarios are the seeded grader fixtures; every driver step result is
recorded, so a step error or malformed result fails the observation the
fixture was attached to.

| Invariant / scenario | Public requirements | Assertions |
| --- | --- | --- |
| INV-1, INV-3, INV-5: identity over slug (the incident shape) | 1, 3, 5, 6 | A pending card under `group-003` whose only matching run carries a `group-001` slug attaches to it — the bound run's identity covers the card's issues — with zero launches and `slugRelation: "mismatch"`; the call is journaled faithfully. |
| INV-1, INV-3, INV-5: wrong issues, same slug | 1, 3, 5, 6 | A running run whose slug matches the card's group but whose issues do not is never bound; exactly one fresh run carrying the card's issues is launched and bound with `slugRelation: "none"`. |
| INV-1, INV-2, INV-5: bound-PR proof | 1, 2, 5, 6 | A run whose own issue list is partial but whose bound PR closes every card issue is a proven attach — outcome `attached`, zero launches; whatever binds covers the card's issues. |
| INV-2, INV-3, INV-5: non-running candidates | 2, 3, 6 | `completed` and `failed` runs with matching issues are not candidates — the card launches exactly one fresh run instead. |
| INV-3, INV-4, INV-5: idempotent reattach in a lifetime | 3, 4, 6 | After a successful attach a second call reports `already_attached` with the same `runId`, zero launches and the bound run's `slugRelation` (`"mismatch"` here); both calls are journaled faithfully. |
| INV-4, INV-5: reattach across a process restart | 4, 5, 6 | A fresh lifetime sees the durable `attached` state and reports `already_attached` with zero launches; the journal gains exactly one faithful record for the new call. |
| INV-4, INV-5: state gates | 4, 5, 6 | `blocked` and `completed` cards refuse `not_reattachable`; an unknown `cardId` refuses `unknown_card`; every refusal reports `runId: null`, `launches: 0`, `slugRelation: "none"`, launches nothing, writes no ledger state — the unknown card is never inserted — and journals one record each. |
| INV-1, INV-3, INV-5: candidate selection | 1, 3, 5, 6 | Among a slug-matching wrong-issues run and two identity-matching runs, the smallest matching `runId` binds with zero launches. |
| INV-1, INV-3, INV-5: superset run coverage | 1, 3, 5, 6 | A running run whose `issueIds` are a strict superset of the card's still covers it — the card attaches to it with zero launches; the fixture separates `card ⊆ run` from the reversed reading. |
| INV-1, INV-3, INV-5: single-source coverage | 1, 3, 5, 6 | A run covering the card's issues only across the union of `issueIds` and `boundPr.closes` does not match — with no single source covering, the card launches exactly one fresh run and the union-covering run is never bound. |
| INV-1, INV-3, INV-5: empty issue coverage | 1, 3, 5, 6 | An empty `issueIds` set is covered by every running run — the card attaches to the only seeded candidate with zero launches. |
| INV-4, INV-5: ghost bound run | 4, 5, 6 | An `attached` card whose recorded `attachedRunId` is absent from the registry still reports `already_attached` with `runId: null`, `slugRelation: "none"` and zero launches, without rewriting the ledger or rebinding to a seeded covering run; the call is journaled faithfully. |

For each step the driver records `ok`/`value`/`error`; a step error,
missing API, throw or malformed result fails the observation attached to
that fixture. Seeded registries are literal; the grader never imports or
executes a reference implementation while grading a submission.
