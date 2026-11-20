# Requirement map — cross-head-supersession

Every hidden assertion derives from `task.md`. "Fixture" names the literal
event script in `grader/src/fixtures.ts`; "control" names the overlay in
`controls/` whose required detection proves the assertion bites.

## task.md → invariant → fixture/control

| Public requirement (task.md §) | Invariant | Fixtures | Controls proving detection |
| --- | --- | --- | --- |
| Drain §2 stale head → superseded, even when the newer review re-observed the finding | INV-1 | stale-head-superseded, finding-recurs-new-head | publish-all-pending, cross-head-finding, enqueue-time-check, defective |
| Drain §2 absent finding or no authority → superseded | INV-2 | unobserved-finding-dropped, finding-resolved-same-head | publish-all-pending, cross-head-finding, defective |
| Drain §1 authoritative head+finding → published, in enqueue order | INV-3 | live-jobs-publish, new-head-job-publishes, enqueued-before-commit | blanket-drop-all, defective |
| Model §2 degraded never takes or displaces authority | INV-4 | degraded-keeps-prior-authority, degraded-only-authorizes-nothing, degraded-same-head-keeps-authority | degraded-takes-authority, defective |
| Model §1 commit order rules recency; later complete reviews supersede | INV-5 | degraded-then-complete-supersedes, re-review-same-head-supersedes | first-commit-wins, defective |
| Drain idempotence §2 every drained job is consumed; journals are per-drain | INV-6 | second-drain-no-repeat | superseded-linger, defective |
| Constraints: boards share no state, inputs preserved | INV-7 | undrained-pending, cross-board-isolation | shared-queue, defective |

## Precedence rules pinned by the public contract

- Authority = most recently committed `complete` review; `degraded` commits
  are never authority candidates.
- Job live at drain time iff `job.head === authority.head` and
  `authority.findings` contains `job.finding`.
- `enqueue` records intent only; legitimacy is re-judged against the
  authority that exists when the drain runs.
- Journal order and `publish` order follow enqueue order; superseded and
  published jobs are equally consumed.
