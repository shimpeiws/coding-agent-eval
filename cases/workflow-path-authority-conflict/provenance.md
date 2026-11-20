# Provenance — workflow-path-authority-conflict

Incident identifier: HS-483 (private source repository; recorded here as
an incident id and public issue/PR numbers only).

## Observed source behavior

- A coding worker processed an issue whose acceptance criteria required
  a change under a workflow path (`.github/workflows/…`).
- The execution lane's path policy forbade edits under that path; the
  apply-stage sanitizer deterministically stripped the forbidden edit
  on every attempt.
- The worker had no notion of an issue-vs-lane authority conflict: it
  entered the sanitizer/verification repair loop, re-generated the same
  edit, watched it stripped, and burned retry cycles producing no work
  until the lane gave up.
- The correct behavior — present after the production fix — is to
  compare the issue-declared required paths against the lane's path
  authority *before* entering the repair loop and surface the conflict
  with provenance, rather than retrying an edit the lane will never
  accept.

## Source-faithful elements in the eval

- The authority split: the issue's acceptance criteria name required
  paths; the lane's policy decides which paths may be applied. Neither
  side alone is a complete authority — the runner must reconcile them.
- The sanitizer is the lane's authority on apply: it honors the policy
  rules and in-scope exceptions itself, and it strips denied edits
  deterministically — so re-applying a stripped edit can never succeed.
- The failure modes: (a) retrying a stripped edit through the
  sanitizer/verification loop instead of reporting the conflict (the
  incident), and (b) the mirror image — treating an explicitly
  permitted path, or a path covered by a scoped exception, as a
  conflict.
- Exceptions are scoped to a specific issue: a grant issued for one
  piece of work does not authorize the same path for another.
- Every lane decision — apply, conflict, no-op, refusal — leaves one
  durable audit record.

## Eval-synthetic choices

- The real patch format, sanitizer and CI verifier are replaced by
  durable fakes (`FakeIssueStore`, `FakePolicyBook`,
  `FakePatchSanitizer`, `FakeVerifier`, `FileAuditJournal`) backed by
  files. Edits are whole-file writes; a required `marker` string stands
  in for acceptance content; there is no live VCS or CI.
- Policy rules are an ordered allow/deny list where the last matching
  rule wins — enough to express "deny the workflow tree, explicitly
  permit one workflow file" — provided as `matchPath`/`decision` so the
  matching rule is not the thing under test.
- Policy exceptions are a seeded fixture list (`issueId`-scoped
  grants), not a negotiated workflow; the runner reads them, it does
  not create them.
- The repair bound is an explicit contract constant (at most two apply
  attempts), where the production loop's bound was implicit; the eval
  needs a deterministic pass/fail line.
- "Issue state" (`open`/`applied`) replaces the incident's lane/card
  bookkeeping — enough to make an idempotent settle observable across
  a process restart.
- The grader owns canonical fakes (`grader/src/fakes.ts`); the driver
  instantiates those and injects them into the submission, so a
  submission cannot weaken the oracle by tampering with its own fake
  classes.

## Source-access limits

- The source repository is private and is never linked from tracked
  content. Behavioral detail above was read from the incident issue's
  description; the linked fix diff and review comments were not
  inspected beyond the issue summary, so fine-grained details of the
  production conflict report (exact field names, provenance shape,
  retry bound) are eval-synthetic choices documented above.
