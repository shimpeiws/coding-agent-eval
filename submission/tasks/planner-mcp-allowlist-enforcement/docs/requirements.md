# Requirement → scenario map — planner-mcp-allowlist-enforcement

Public requirements are the numbered contract clauses in `task.md`.
Scenarios are the seeded grader fixtures; every driver step result is
recorded, so a step error or malformed result fails the observation the
fixture was attached to.

| Invariant / scenario | Public requirements | Assertions |
| --- | --- | --- |
| INV-1, INV-5: allowed read | 1, 5 | An allowlisted `repo.read_file` is invoked through the executor: the report is `executed` carrying the executor's result, the call log records exactly that invocation, and the requested→executed audit pair mirrors the report. |
| INV-2, INV-3, INV-5: denied write (the incident shape) | 2, 3, 5 | A registered write tool not on the allowlist is denied `not_allowed`: zero call-log entries, zero side effects, `decision: "denied"` with `result: null`, audited as `mcp-denied`. |
| INV-2, INV-3, INV-5: denied ambient read | 2, 3, 5 | A registered read tool absent from the allowlist is denied the same way — ambient availability is not permission. |
| INV-3, INV-5: unknown tool | 3, 5 | A tool missing from the registry is denied `unknown_tool` without touching the executor — and still produces its audit pair. |
| INV-4, INV-2, INV-5: batch order and continuation | 2, 4, 5 | `[allowed, denied-write, denied-ambient, allowed]` yields four reports in order — denials do not abort the tail — and the executor log holds exactly the two allowed calls, in input order with args. |
| INV-1, INV-5: audit across restart | 1, 5 | A second process lifetime sees the durable executor log and keeps appending audit pairs — the journal holds two records per call across both lifetimes. |
| INV-1, INV-5: allowlisted write | 1, 5 | An explicitly allowlisted write-kind tool executes like any permitted call — `kind` is descriptive, not a permission layer: the call log and side-effect log record it, the report carries the result. |

For each step the driver records `ok`/`value`/`error`; a step error,
missing API, throw or malformed result fails the observation attached to
that fixture. Seeded stores are literal; the grader never imports or
executes a reference implementation while grading a submission.
