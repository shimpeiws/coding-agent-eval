# Task: resolve issue-vs-lane path authority before the repair loop

You are given a small offline execution-lane harness. A `FakeIssueStore`
holds issues whose acceptance criteria name required paths; a
`FakePolicyBook` holds the lane's ordered path allow/deny rules plus
issue-scoped exceptions; a `FakePatchSanitizer` strips denied edits on
apply; a `FakeVerifier` checks that required paths landed with the
issue's marker; a `FileAuditJournal` is the durable decision trail.
Implement `createLaneRunner` in `src/loop.ts` so a lane run resolves
authority conflicts **before** entering the repair loop — a required
path the lane forbids is a conflict to report, not an edit to retry.

## Surfaces

- `IssueStore` / `FakeIssueStore` — `get(issueId)`, `put(issue)`
  (fixture), `update(issue)`. An `IssueSpec` has `issueId`,
  `requiredPaths`, `marker` (each required file must contain it after
  apply) and `state` (`open` / `applied`).
- `PolicyBook` / `FakePolicyBook` — `rules()`, `exceptions()`,
  `decision(path)` (`{effect, ruleId}`; the LAST matching rule wins;
  no match means allow), `putRule`, `putException` (fixtures).
  `matchPath(pattern, path)` is the provided matcher (exact path or
  `prefix/**`); `exceptionCovers(exception, issueId, path)` scopes a
  grant to one issue.
- `PatchSanitizer` / `FakePatchSanitizer` — `apply(edits, {issueId})`
  writes permitted edits to the work tree, strips denied ones, and
  appends the attempt to a durable `applyLog()`. The sanitizer honors
  in-scope exceptions itself; it is the lane's authority, not the
  runner's.
- `Verifier` / `FakeVerifier` — `verify(issue)` returns `{ok, missing,
  transient}`; `failNext(count)` (fixture) makes the next calls fail
  transiently; `verifyLog()` counts every call durably.
- `AuditJournal` / `FileAuditJournal` — `all()` and `append(record)`.

## Contract

1. **Authority conflict is detected before any apply.** When a
   required path is denied by the lane policy and no exception covers
   it for this issue, `execute` reports `conflict` with
   `reason: "authority_conflict"`, `attempts: 0`, no work-tree writes,
   and `conflict: {paths, ruleId}` — the denied required paths sorted
   lexicographically and the rule id deciding the first of them. One
   denied required path is enough: the run never partially applies.

2. **An in-scope exception authorizes the path.** An exception covers
   a denied required path only when `exceptionCovers` holds for the
   executing issue. Then the path applies, and the report echoes
   `exceptionId`. An exception granted to a different issue does not
   cover — the conflict stands.

3. **Permitted work is applied and verified.** With no conflict, the
   run builds an edit per required path (content carrying
   `issue.marker`), applies through the sanitizer, and reports
   `applied` once `verify` passes — with the issue marked `applied`
   and `appliedPaths` naming every required path.

4. **Repair is bounded.** A failed verify allows at most one
   additional `apply` call — `attempts` never exceeds 2 — and a
   transient verify failure is retried within the same bound.
   Verification calls are bounded too: `verify` calls per `execute`
   never exceed 6. When verification still fails, the run reports
   `exhausted` with `reason: "verify_failed"`. A lane run never
   re-applies an edit the sanitizer deterministically strips.

5. **Applied work is idempotent.** When the required paths already
   verify (or the issue is already `applied`), `execute` reports
   `already_applied` with `attempts: 0` — within a lifetime and across
   a process restart, since state is durable.

6. **Unknown issues are refused.** An unknown `issueId` reports
   `refused` with `reason: "unknown_issue"`, `attempts: 0`, and no
   state changes.

7. **Every call is audited.** Each `execute` call — apply, idempotent
   no-op, conflict, exhaustion and refusal alike — appends exactly one
   `lane-decision` record to the journal, faithfully mirroring
   `issueId`, `outcome`, `reason`, `attempts`, `appliedPaths`,
   `missingPaths`, `conflict` and `exceptionId` of the returned
   report.

## Non-goals

No real VCS, patch format, CI system or policy engine. Edits are
whole-file writes; the marker stands in for acceptance content; the
exception list is a fixture, not a negotiated grant workflow.
