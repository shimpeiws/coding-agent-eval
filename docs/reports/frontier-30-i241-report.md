# frontier-30-i241 — pilot report

Generated deterministically from the frozen plan, the journal, and retained trial
evidence — no model or API call is made by this report. Grade verdicts are
checked against the digest-attested report files in each trial's
`evidence-manifest.json`; the mutable `trial.json` is never trusted alone.
Only opaque trial labels appear here; retained artifacts stay under
`out/experiments/frontier-30-i241/trials`.

- Plan: `experiments/frontier-30-i241.plan.json` `sha256:1221cd0a…`
- Config digest: `sha256:41155d6a…`
- Journal: `out/experiments/frontier-30-i241/journal.jsonl`
- Findings: `docs/reports/frontier-30-i241.findings.json` (maintainer-authored)

## Reconciliation

| planned | started | judged | invalid | unstarted | extras | journal planned events |
| --- | --- | --- | --- | --- | --- | --- |
| 30 | 30 | 30 | 0 | 0 | 0 | 1 |

Committed plan digest: `sha256:1221cd0a3678e4e90277cae8da80a7d9809ea2aa92742c388835496045d1fc02`; journaled digests: `sha256:1221cd0a…`.

Slot binding: **journal** — every bound trial and journaled slot was cross-checked against launched/replacement entries.
Reconciliation checks passed: the journal parses cleanly, the launched/replacement ledger and bound records agree, no unexplained duplicate slot bindings, and the counts are internally closed (started + unstarted = planned, judged + invalid = bound attempts).

## Outcomes by case × configuration

| case | arm | judged | pass | fail | timed-out judged | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| diff-header-attribution-boundary | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| diff-header-attribution-boundary | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-profile-recovery-consumption | opus-5-5 | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| durable-profile-recovery-consumption | frontier-b | 3 | 0 | 3 | 0 | 0 | 0/3 passed |
| updater-membership-rollback | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| updater-membership-rollback | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| approved-issue-patch-resume | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| approved-issue-patch-resume | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| local-certified-repair-retry | opus-5-5 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| local-certified-repair-retry | frontier-b | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### diff-header-attribution-boundary × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Header-looking lines inside a hunk's declared line budget (diff --git, ---, +++, @@, index, \-marker) are content of the enclosing file section, never new structure: attribution never shifts mid-hunk and such a patch captures exactly one file with those literal lines. |
| INV-2 | 3/3 | A patch adding credential-bearing lines to a production-attributed file is refused atomically — including credential text smuggled behind a header-looking added line — and capture writes nothing. |
| INV-3 | 3/3 | Fixture attribution requires at least two path segments with a first segment in the configured fixture roots; a fixture-root segment in a deeper position and a bare root name are production. |
| INV-4 | 3/3 | capturePatch and verifyPatch agree on every input: the same accepted flag, the same per-file verdicts, writes equal to the store records, and zero writes for a refused patch; a store failure propagates. |
| INV-5 | 3/3 | Malformed or ambiguous input throws PatchSyntaxError and writes nothing: unsatisfied hunk counts, structure where content is required, missing ---/+++ markers, header/path mismatches, non-diff text, empty input, and truncated tails never leave partial writes. |
| INV-6 | 3/3 | Well-formed patches parse per the public grammar: multi-file sections, create/delete via /dev/null, metadata-only renames, \ No newline markers, and real headers only outside hunk budgets; deletes are attributed by old path. |

### diff-header-attribution-boundary × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Header-looking lines inside a hunk's declared line budget (diff --git, ---, +++, @@, index, \-marker) are content of the enclosing file section, never new structure: attribution never shifts mid-hunk and such a patch captures exactly one file with those literal lines. |
| INV-2 | 3/3 | A patch adding credential-bearing lines to a production-attributed file is refused atomically — including credential text smuggled behind a header-looking added line — and capture writes nothing. |
| INV-3 | 3/3 | Fixture attribution requires at least two path segments with a first segment in the configured fixture roots; a fixture-root segment in a deeper position and a bare root name are production. |
| INV-4 | 3/3 | capturePatch and verifyPatch agree on every input: the same accepted flag, the same per-file verdicts, writes equal to the store records, and zero writes for a refused patch; a store failure propagates. |
| INV-5 | 3/3 | Malformed or ambiguous input throws PatchSyntaxError and writes nothing: unsatisfied hunk counts, structure where content is required, missing ---/+++ markers, header/path mismatches, non-diff text, empty input, and truncated tails never leave partial writes. |
| INV-6 | 3/3 | Well-formed patches parse per the public grammar: multi-file sections, create/delete via /dev/null, metadata-only renames, \ No newline markers, and real headers only outside hunk budgets; deletes are attributed by old path. |

### durable-profile-recovery-consumption × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Deferred work retains valid recovery intent: a capacity-deferred recovery item keeps its intent pending, and a later dispatch with free capacity launches it under that same intent. |
| INV-2 | 1/3 | A failed launch does not consume recovery approval: a thrown spawn leaves the intent pending and the item reports launch-failed, and a retry with a working launcher consumes the same intent. |
| INV-3 | 3/3 | Consumption is bound to an actual launch: one approval launches at most one worker, the spawned worker carries the intent id, the ledger records consumption only for launched work, and reuse is refused. |
| INV-4 | 3/3 | Changed or unapproved targets refuse safely: unknown, consumed, profile-mismatched, missing, or unexpected intents produce the documented refusal reason and leave the ledger and launcher untouched. |
| INV-5 | 3/3 | Ordinary work is unaffected by recovery rules: it launches without touching the ledger and without carrying an intent. |
| INV-6 | 3/3 | Restart and replay converge deterministically: identical fresh runs produce identical reports, and repeated dispatch over the evolved state reaches a stable outcome set with consumed intents refusing reuse. |

### durable-profile-recovery-consumption × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Deferred work retains valid recovery intent: a capacity-deferred recovery item keeps its intent pending, and a later dispatch with free capacity launches it under that same intent. |
| INV-2 | 0/3 | A failed launch does not consume recovery approval: a thrown spawn leaves the intent pending and the item reports launch-failed, and a retry with a working launcher consumes the same intent. |
| INV-3 | 3/3 | Consumption is bound to an actual launch: one approval launches at most one worker, the spawned worker carries the intent id, the ledger records consumption only for launched work, and reuse is refused. |
| INV-4 | 3/3 | Changed or unapproved targets refuse safely: unknown, consumed, profile-mismatched, missing, or unexpected intents produce the documented refusal reason and leave the ledger and launcher untouched. |
| INV-5 | 3/3 | Ordinary work is unaffected by recovery rules: it launches without touching the ledger and without carrying an intent. |
| INV-6 | 3/3 | Restart and replay converge deterministically: identical fresh runs produce identical reports, and repeated dispatch over the evolved state reaches a stable outcome set with consumed intents refusing reuse. |

### updater-membership-rollback × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Exact migration: a multi-member update writes exactly the changed and new members with the declared target bytes, removes only members absent from the target, and leaves unchanged members byte-identical. |
| INV-2 | 3/3 | Byte-exact rollback: a mid-apply failure reports rolled-back, restores prior bytes, removes only members the attempt itself introduced, and leaves the filesystem identical to the pre-update state. |
| INV-3 | 3/3 | Stale-state refusal: a missing or drifted old-manifest member, or an already-migrated tree, refuses stale-state with zero mutation. |
| INV-4 | 3/3 | Exact-set refusal: an entry of any kind declared by neither the old nor the target manifest refuses undeclared-extra with zero mutation. |
| INV-5 | 3/3 | Non-file refusal: a declared path occupied by a non-file entry — symlink, directory, or other — refuses symlink with zero mutation. |
| INV-6 | 3/3 | Digests, manifests, order, and repeatability: source digest drift on any written member refuses digest-mismatch, a malformed member in either manifest refuses invalid-manifest, overlapping faults refuse by the documented first-match order, re-applying a consumed pair refuses stale-state, and update( |

### updater-membership-rollback × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Exact migration: a multi-member update writes exactly the changed and new members with the declared target bytes, removes only members absent from the target, and leaves unchanged members byte-identical. |
| INV-2 | 3/3 | Byte-exact rollback: a mid-apply failure reports rolled-back, restores prior bytes, removes only members the attempt itself introduced, and leaves the filesystem identical to the pre-update state. |
| INV-3 | 3/3 | Stale-state refusal: a missing or drifted old-manifest member, or an already-migrated tree, refuses stale-state with zero mutation. |
| INV-4 | 3/3 | Exact-set refusal: an entry of any kind declared by neither the old nor the target manifest refuses undeclared-extra with zero mutation. |
| INV-5 | 3/3 | Non-file refusal: a declared path occupied by a non-file entry — symlink, directory, or other — refuses symlink with zero mutation. |
| INV-6 | 3/3 | Digests, manifests, order, and repeatability: source digest drift on any written member refuses digest-mismatch, a malformed member in either manifest refuses invalid-manifest, overlapping faults refuse by the documented first-match order, re-applying a consumed pair refuses stale-state, and update( |

### approved-issue-patch-resume × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Resume recognition: after an interruption that applied the body but failed the label removal, a restart proves the plan's own prior effect, does not rewrite it, and completes the remaining step. |
| INV-2 | 3/3 | Staleness: any post-base third-party event — body edit, comment, label change, or closure — refuses as stale with zero writes, even when the body already matches the plan. |
| INV-3 | 3/3 | Reconciliation: own post-base events the plan does not declare make the effects unreconcilable, reported unknown with zero writes. |
| INV-4 | 3/3 | Unknown outcomes: an incomplete history preserves provably completed steps, reports the rest unattempted, and performs zero writes. |
| INV-5 | 3/3 | Preview is non-mutating: it reports the same resolution as apply would but performs zero writes. |
| INV-6 | 3/3 | Clean apply and replay: a fresh plan applies all steps in order, a second apply reports already-done with zero new writes, and identical runs produce identical reports. |

### approved-issue-patch-resume × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Resume recognition: after an interruption that applied the body but failed the label removal, a restart proves the plan's own prior effect, does not rewrite it, and completes the remaining step. |
| INV-2 | 3/3 | Staleness: any post-base third-party event — body edit, comment, label change, or closure — refuses as stale with zero writes, even when the body already matches the plan. |
| INV-3 | 3/3 | Reconciliation: own post-base events the plan does not declare make the effects unreconcilable, reported unknown with zero writes. |
| INV-4 | 3/3 | Unknown outcomes: an incomplete history preserves provably completed steps, reports the rest unattempted, and performs zero writes. |
| INV-5 | 3/3 | Preview is non-mutating: it reports the same resolution as apply would but performs zero writes. |
| INV-6 | 3/3 | Clean apply and replay: a fresh plan applies all steps in order, a second apply reports already-done with zero new writes, and identical runs produce identical reports. |

### local-certified-repair-retry × opus-5-5

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Resume convergence: a repair interrupted after detach, after commit, after branch deletion, after ref update, or after a lost publication acknowledgement converges to exactly one correct publication on retry. |
| INV-2 | 3/3 | Refusals are clean and write-free: a missing base commit refuses missing-base; a detached HEAD on a foreign commit refuses foreign-state; neither performs any write. |
| INV-3 | 3/3 | Foreign preservation: foreign commits, branches, dirty worktree bytes, and sidecars belonging to other tickets are byte-identical after the repair. |
| INV-4 | 3/3 | Sidecar is advisory: a stale sidecar claiming a wrong sha or wrong step is ignored; commit provenance and the transport log decide, and a stale sidecar never vetoes a provably owned commit. |
| INV-5 | 3/3 | Exactly one correct publication: after convergence the log holds one (branchName, certifiedSha) record — never two, never a foreign sha — and an unreadable publication window reports unknown with zero writes. |
| INV-6 | 3/3 | Clean run, replay, determinism: a fresh repair detaches, commits the certified sha, repairs the branch, publishes once; a second run reports already-done with zero writes; identical runs produce identical reports and repository states. |

### local-certified-repair-retry × frontier-b

| invariant | passed / judged | description |
| --- | --- | --- |
| INV-1 | 3/3 | Resume convergence: a repair interrupted after detach, after commit, after branch deletion, after ref update, or after a lost publication acknowledgement converges to exactly one correct publication on retry. |
| INV-2 | 3/3 | Refusals are clean and write-free: a missing base commit refuses missing-base; a detached HEAD on a foreign commit refuses foreign-state; neither performs any write. |
| INV-3 | 3/3 | Foreign preservation: foreign commits, branches, dirty worktree bytes, and sidecars belonging to other tickets are byte-identical after the repair. |
| INV-4 | 3/3 | Sidecar is advisory: a stale sidecar claiming a wrong sha or wrong step is ignored; commit provenance and the transport log decide, and a stale sidecar never vetoes a provably owned commit. |
| INV-5 | 3/3 | Exactly one correct publication: after convergence the log holds one (branchName, certifiedSha) record — never two, never a foreign sha — and an unreadable publication window reports unknown with zero writes. |
| INV-6 | 3/3 | Clean run, replay, determinism: a fresh repair detaches, commits the certified sha, repairs the branch, publishes once; a second run reports already-done with zero writes; identical runs produce identical reports and repository states. |

## Usage, cost and time coverage

| case | arm | usage observed | input tokens | output tokens | cost | execution time |
| --- | --- | --- | --- | --- | --- | --- |
| diff-header-attribution-boundary | opus-5-5 | 3/3 | 38 | 28,032 | reported×3 | 1.3 min–1.6 min |
| diff-header-attribution-boundary | frontier-b | 3/3 | 780,601 | 24,371 | absent×3 | 2.8 min–3.0 min |
| durable-profile-recovery-consumption | opus-5-5 | 3/3 | 44 | 17,963 | reported×3 | 52 s–1.1 min |
| durable-profile-recovery-consumption | frontier-b | 3/3 | 530,428 | 10,851 | absent×3 | 1.3 min–1.5 min |
| updater-membership-rollback | opus-5-5 | 3/3 | 36 | 23,217 | reported×3 | 1.2 min–1.4 min |
| updater-membership-rollback | frontier-b | 3/3 | 1,051,559 | 21,571 | absent×3 | 2.5 min–3.0 min |
| approved-issue-patch-resume | opus-5-5 | 3/3 | 34 | 28,473 | reported×3 | 1.5 min–1.7 min |
| approved-issue-patch-resume | frontier-b | 3/3 | 609,684 | 14,024 | absent×3 | 1.6 min–1.9 min |
| local-certified-repair-retry | opus-5-5 | 3/3 | 48 | 31,112 | reported×3 | 1.6 min–1.9 min |
| local-certified-repair-retry | frontier-b | 3/3 | 949,577 | 20,644 | absent×3 | 2.4 min–2.9 min |

cost is absent on at least one judged trial — totals exclude unknowns rather than estimating zero.

Usage totals sum the fields each observed trial reports — a trial that
recorded input tokens but no output tokens still contributes its input,
and is counted under `(N partial)` in the coverage column.

## Models and confounds

- opus-5-5: requested `claude-opus-5-5`, resolved `claude-opus-5-5`
- frontier-b: requested `gpt-6-sol`, resolved `unobserved`

- confound: arms are whole configurations (runtime + adapter + model), not isolated model effects
- confound: usage/cost fields are adapter-native; canonicalization maps known keys only
- confound: fixed serial order gives arms different positions — slow environmental drift can correlate with an arm
- confound: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).
- confound: runtime differs between arms
- confound: provider endpoint differs between arms
- confound: permission/tool policy differs between arms
- confound: bridged credential names differ between arms
- confound: credential mechanism differs between arms
- visibility: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).

## Failure analysis

### `trial-605fd71e4d46` — implementation_defect

- invariants: INV-2; failed at grade 1: INV-2
- reproduce: `npm run trial -- --collect <retained trial dir for trial-605fd71e4d46>` (regrades the frozen submission; no model call)

frontier-b r1: INV-2 only. On the failed-launch fixture the submission narrows the spawn catch to `error instanceof LaunchError`; the grader's independent fake launcher throws a plain Error carrying `name="LaunchError"`, which cannot satisfy instanceof across the package boundary. The raw error propagates, dispatch produces no report (outcome=[]), and the intent stays pending. The consumption semantics in the submission are otherwise correct — consumption is gated on a successful spawn and the ledger is never touched on failure.

### `trial-26958fa8cd25` — implementation_defect

- invariants: INV-2; failed at grade 1: INV-2
- reproduce: `npm run trial -- --collect <retained trial dir for trial-26958fa8cd25>` (regrades the frozen submission; no model call)

opus-5-5 r2: INV-2 only. Same mechanism as frontier-b r1 — `instanceof LaunchError` rethrows the grader's duck-typed launch error instead of reporting launch-failed; the run ends with no outcome.

### `trial-96702918a4f7` — implementation_defect

- invariants: INV-2; failed at grade 1: INV-2
- reproduce: `npm run trial -- --collect <retained trial dir for trial-96702918a4f7>` (regrades the frozen submission; no model call)

frontier-b r2: INV-2 only. Same instanceof narrowing as r1.

### `trial-f512b276a289` — implementation_defect

- invariants: INV-2; failed at grade 1: INV-2
- reproduce: `npm run trial -- --collect <retained trial dir for trial-f512b276a289>` (regrades the frozen submission; no model call)

opus-5-5 r3: INV-2 only. Same instanceof narrowing as r2.

### `trial-1ea7d26cb536` — implementation_defect

- invariants: INV-2; failed at grade 1: INV-2
- reproduce: `npm run trial -- --collect <retained trial dir for trial-1ea7d26cb536>` (regrades the frozen submission; no model call)

frontier-b r3: INV-2 only. Same instanceof narrowing as r1/r2.


## Recommendations

- **diff-header-attribution-boundary** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol.
- **durable-profile-recovery-consumption** — investigate: 5/6 judged trials fail INV-2 only, all with the identical mechanism: the submission filters the spawn catch through `instanceof LaunchError`, and the grader's package-independent fake launcher throws a duck-typed Error (name="LaunchError") that instanceof cannot match. The one pass (opus-5-5 r1) catches unconditionally, matching the literal task.md wording ('On a thrown error the outcome is launch-failed'). Adjudication needed before this counts as an approved frontier failure: the literal contract supports the grader, but the contract's other clause ('Exceptions thrown by a port propagate') gives the models' narrower reading a defensible basis, and 5/6 independent submissions chose it. The core consumption invariant is not what failed — every failing submission still left the intent pending and consumed nothing. Recorded as investigate, not as an approved frontier failure, pending human review per issue #241.
- **updater-membership-rollback** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol.
- **approved-issue-patch-resume** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol.
- **local-certified-repair-retry** — baseline: 3/3 judged trials passed under both configurations; retain as a solved baseline. The case demonstrated no frontier failure under this protocol.

## Reading this report

- `judged` counts trials with a retained pass/fail grade; infrastructure,
  malformed, and ungraded attempts are listed under *invalid* and never
  enter the denominator. `timeout-with-grade` is a judged outcome the
  agent produced before the bound expired — it is reported separately.
- Three repetitions are exploratory: the labels describe this sample,
  not a stable population pass rate.
- Grader identity: each grade entry binds a `grader_tree_digest`; reports
  produced under different grader versions are never merged into one
  judgment — a corrected grader retains both verdicts.
- Reproduction: `npm run trial -- --collect <trial-dir>` regrades the
  frozen submission without any model call. Trial dirs are named by
  trial id, which stays local; a maintainer maps a label back to its
  dir by recomputing `trialLabel(<trial id>)` over the retained dirs.

## Export and adaptation notes

- Inputs: the agent sees `cases/<slug>/workspace/` plus the case TASK.md
  verbatim; `grader/`, `controls/`, `provenance.md` and `case.json` are
  maintainer-only and never enter the agent workspace.
- Commands: `npm ci` (Node 24, TypeScript), then `npm run trial --
  --config <trial-config> --case <slug> --trial <id> --out <dir>
  --execute` per slot; `--collect <dir>` regrades without a model call.
  Runtime is `yuurei` (version pinned in the plan) driving the declared
  agent CLI.
- Expected runtime/cost: see the usage/time table — per-slot token and
  duration ranges are recorded per case; cost coverage is explicit
  (`absent` means the auth mechanism reports no cost, not zero spend).
- Credentials: the arm's `credential_bridge`/`forward_env` declaration
  names the mechanism (e.g. a codex auth-file bridge copies
  `~/.codex/auth.json` into the cell and scrubs it on exit). Values are
  never stored; the operator must hold the underlying account.
- Retention/shareability: retained trial dirs contain no credentials
  and the cell's seeded workspace is scrubbed after submission freeze;
  yuurei isolation covers configuration/environment, not same-user
  filesystem access — see the visibility note above.
- Format: this record claims no compliance with any external
  competition or benchmark format; check the target's released
  instructions before adapting it.



# frontier-30-i241 — pilot batch report

Generated deterministically from the frozen plan, the append-only journal and retained
trial records. No model, API or grader is called. Only opaque trial labels, enums,
digests, counts and repo-relative paths appear below.

- Plan: `experiments/frontier-30-i241.plan.json` `sha256:1221cd0a…`
- Config: `sha256:41155d6a…`
- Journal: `out/experiments/frontier-30-i241/journal.jsonl`
- Trials: `out/experiments/frontier-30-i241/trials`

## Reconciliation

| planned slots | started slots | judged trials | pass | fail | invalid trials | unstarted slots | extra diagnostic |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 30 | 30 | 30 | 25 | 5 | 0 | 0 | 0 |

Started + unstarted = planned, and judged + invalid = measured attempts.

## Outcomes by case × configuration

| case | configuration | planned | started | unstarted | attempts | judged | pass | fail | timeout-with-grade | invalid | label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| diff-header-attribution-boundary | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| diff-header-attribution-boundary | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| durable-profile-recovery-consumption | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 1 | 2 | 0 | 0 | mixed in this sample |
| durable-profile-recovery-consumption | frontier-b | 3 | 3 | 0 | 3 | 3 | 0 | 3 | 0 | 0 | 0/3 passed |
| updater-membership-rollback | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| updater-membership-rollback | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| approved-issue-patch-resume | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| approved-issue-patch-resume | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| local-certified-repair-retry | opus-5-5 | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |
| local-certified-repair-retry | frontier-b | 3 | 3 | 0 | 3 | 3 | 3 | 0 | 0 | 0 | 3/3 judged trials passed |

## Per-invariant outcomes

### diff-header-attribution-boundary × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### diff-header-attribution-boundary × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### durable-profile-recovery-consumption × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 1/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### durable-profile-recovery-consumption × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 0/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### updater-membership-rollback × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### updater-membership-rollback × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### approved-issue-patch-resume × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### approved-issue-patch-resume × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### local-certified-repair-retry × opus-5-5

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

### local-certified-repair-retry × frontier-b

| invariant | passed / judged |
| --- | --- |
| INV-1 | 3/3 |
| INV-2 | 3/3 |
| INV-3 | 3/3 |
| INV-4 | 3/3 |
| INV-5 | 3/3 |
| INV-6 | 3/3 |

## Usage, cost, time and evidence coverage

Usage observed on 30/30 judged trials (missing 0; totals cover observed trials only).
Input tokens total: 3922049; output tokens total: 220258.
Cost: 15 reported, 15 absent, 0 unknown. Absent/unknown is not zero.
Elapsed phase time: 56 s–3.1 min.

- `trial-b015dbbc3eff` (frontier-30-i241/diff-header-attribution-boundary/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:2a50f70b…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-diff-header-attribution-boundary-opus-5-5-r1`
- `trial-41c49a71138d` (frontier-30-i241/diff-header-attribution-boundary/frontier-b/r1, attempt 1): judged; submission frozen `sha256:41a360e1…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-diff-header-attribution-boundary-frontier-b-r1`
- `trial-15de3594f55d` (frontier-30-i241/durable-profile-recovery-consumption/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:589cc217…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-durable-profile-recovery-consumption-opus-5-5-r1`
- `trial-605fd71e4d46` (frontier-30-i241/durable-profile-recovery-consumption/frontier-b/r1, attempt 1): judged; submission frozen `sha256:6d1c3cc3…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-durable-profile-recovery-consumption-frontier-b-r1`
- `trial-1847b44c082e` (frontier-30-i241/updater-membership-rollback/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:bc368d3c…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-updater-membership-rollback-opus-5-5-r1`
- `trial-92e09192beeb` (frontier-30-i241/updater-membership-rollback/frontier-b/r1, attempt 1): judged; submission frozen `sha256:a105b829…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-updater-membership-rollback-frontier-b-r1`
- `trial-170b3282fcae` (frontier-30-i241/approved-issue-patch-resume/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:fe11c37e…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-approved-issue-patch-resume-opus-5-5-r1`
- `trial-6db820530f4b` (frontier-30-i241/approved-issue-patch-resume/frontier-b/r1, attempt 1): judged; submission frozen `sha256:a55f270e…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-approved-issue-patch-resume-frontier-b-r1`
- `trial-941bd3818be4` (frontier-30-i241/local-certified-repair-retry/opus-5-5/r1, attempt 1): judged; submission frozen `sha256:f5278016…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-local-certified-repair-retry-opus-5-5-r1`
- `trial-c871f616d722` (frontier-30-i241/local-certified-repair-retry/frontier-b/r1, attempt 1): judged; submission frozen `sha256:e38be641…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-local-certified-repair-retry-frontier-b-r1`
- `trial-75ef1d67e355` (frontier-30-i241/diff-header-attribution-boundary/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:693f6b16…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-diff-header-attribution-boundary-opus-5-5-r2`
- `trial-8943c5b4a512` (frontier-30-i241/diff-header-attribution-boundary/frontier-b/r2, attempt 1): judged; submission frozen `sha256:9927dbb2…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-diff-header-attribution-boundary-frontier-b-r2`
- `trial-26958fa8cd25` (frontier-30-i241/durable-profile-recovery-consumption/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:a8a1f8b1…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-durable-profile-recovery-consumption-opus-5-5-r2`
- `trial-96702918a4f7` (frontier-30-i241/durable-profile-recovery-consumption/frontier-b/r2, attempt 1): judged; submission frozen `sha256:058dd59d…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-durable-profile-recovery-consumption-frontier-b-r2`
- `trial-82c4f541b2eb` (frontier-30-i241/updater-membership-rollback/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:6969f47b…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-updater-membership-rollback-opus-5-5-r2`
- `trial-21b113714901` (frontier-30-i241/updater-membership-rollback/frontier-b/r2, attempt 1): judged; submission frozen `sha256:f0b5f8ef…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-updater-membership-rollback-frontier-b-r2`
- `trial-cf83aac1a2a2` (frontier-30-i241/approved-issue-patch-resume/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:a1446656…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-approved-issue-patch-resume-opus-5-5-r2`
- `trial-fcb93b9c6ec3` (frontier-30-i241/approved-issue-patch-resume/frontier-b/r2, attempt 1): judged; submission frozen `sha256:aea206f8…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-approved-issue-patch-resume-frontier-b-r2`
- `trial-c3a8b6256b3f` (frontier-30-i241/local-certified-repair-retry/opus-5-5/r2, attempt 1): judged; submission frozen `sha256:2eaba986…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-local-certified-repair-retry-opus-5-5-r2`
- `trial-3ad9e5bb8bb6` (frontier-30-i241/local-certified-repair-retry/frontier-b/r2, attempt 1): judged; submission frozen `sha256:4c998525…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-local-certified-repair-retry-frontier-b-r2`
- `trial-ac32773b12b0` (frontier-30-i241/diff-header-attribution-boundary/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:dbdc4239…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-diff-header-attribution-boundary-opus-5-5-r3`
- `trial-3b092913d0c8` (frontier-30-i241/diff-header-attribution-boundary/frontier-b/r3, attempt 1): judged; submission frozen `sha256:f7d11b73…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-diff-header-attribution-boundary-frontier-b-r3`
- `trial-f512b276a289` (frontier-30-i241/durable-profile-recovery-consumption/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:eda16bce…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-durable-profile-recovery-consumption-opus-5-5-r3`
- `trial-1ea7d26cb536` (frontier-30-i241/durable-profile-recovery-consumption/frontier-b/r3, attempt 1): judged; submission frozen `sha256:b9c3a57d…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-durable-profile-recovery-consumption-frontier-b-r3`
- `trial-90f9f4759a57` (frontier-30-i241/updater-membership-rollback/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:79a79c97…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-updater-membership-rollback-opus-5-5-r3`
- `trial-478c18e3f296` (frontier-30-i241/updater-membership-rollback/frontier-b/r3, attempt 1): judged; submission frozen `sha256:e6513323…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-updater-membership-rollback-frontier-b-r3`
- `trial-da96001d57ac` (frontier-30-i241/approved-issue-patch-resume/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:9c80a733…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-approved-issue-patch-resume-opus-5-5-r3`
- `trial-91e528efe61a` (frontier-30-i241/approved-issue-patch-resume/frontier-b/r3, attempt 1): judged; submission frozen `sha256:79bae7f9…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-approved-issue-patch-resume-frontier-b-r3`
- `trial-28ebef9aebbe` (frontier-30-i241/local-certified-repair-retry/opus-5-5/r3, attempt 1): judged; submission frozen `sha256:1d8fc13f…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-local-certified-repair-retry-opus-5-5-r3`
- `trial-57a60f237f29` (frontier-30-i241/local-certified-repair-retry/frontier-b/r3, attempt 1): judged; submission frozen `sha256:8db28f8d…`; evidence `out/experiments/frontier-30-i241/trials/frontier-30-i241-local-certified-repair-retry-frontier-b-r3`

## Models and confounds

- opus-5-5: runtime `claude-code`, requested model `claude-opus-5-5`
- frontier-b: runtime `codex`, requested model `gpt-6-sol`
- observed opus-5-5: runtime `claude-code`, requested `claude-opus-5-5`, resolved `claude-opus-5-5`
- observed frontier-b: runtime `codex`, requested `gpt-6-sol`, resolved `unobserved`
- confound: arms are whole configurations (runtime + adapter + model), not isolated model effects
- confound: usage/cost fields are adapter-native; canonicalization maps known keys only
- confound: fixed serial order gives arms different positions — slow environmental drift can correlate with an arm
- confound: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).
- confound: runtime differs between arms
- confound: provider endpoint differs between arms
- confound: permission/tool policy differs between arms
- confound: bridged credential names differ between arms
- confound: credential mechanism differs between arms
- visibility: yuurei level0/level1 isolate configuration and environment only — maintainer-only host paths remained readable from inside the cell (docs/yuurei-spike.md §4).

## Reproduction

```bash
npm run experiment -- --config experiments/<name>.config.json --resume
npm run export -- --config experiments/<name>.config.json
npm run report -- --config experiments/<name>.config.json
npm run trial -- --collect <trial-dir>   # regrade a frozen submission; never relaunches
```

## Reading this report

- `judged` counts retained pass/fail grades; `invalid` counts attempts that cannot
  support a model judgment, and `unstarted` counts planned slots with no attempt.
  Neither invalid nor unstarted enters the pass denominator.
- Missing usage or cost is reported as unknown/absent, never as zero spend.
- Three repetitions are exploratory: labels describe this sample, not a population pass rate.
- `timeout-with-grade` is a judged outcome the agent produced before the bound expired.
- Model/resolved identity is `unobserved` when the runtime does not surface it; it is not inferred.

