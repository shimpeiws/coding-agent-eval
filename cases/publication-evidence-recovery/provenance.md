# Provenance — publication-evidence-recovery

Maintainer-only. Never copied into an agent workspace.

- Incident: `PR-316` — this case is not drawn from the private incident
  inventory (`F-*`). Its provenance is the review history of an
  **unconverged** upstream pull request, recorded here as an opaque
  identifier.
- Primary evidence: pull request #316 (open at capture, head
  `af1b2ae502ff0fa9e57e2a98286755785e03728a`, merge-base
  `e9454691ce6386d3e453ef16c4874603633cf17d`), implementing issue #210
  ("review: asynchronous GitHub projection outbox and evidence
  artifacts"). The finding this case preserves is Devin Review
  `BUG_0002` on head `af1b2ae` (`projection-drain.ts`, settle/evidence
  ordering), unfixed at capture.
- No URLs are recorded, because the upstream repository is private and
  this repository may become public. Commit identifiers are opaque; they
  are not resolvable without the private repository.
- A private evidence package (session logs, review snapshots, git
  bundle, consumption record, candidate ledger, synthetic repro) is
  retained by the maintainer outside this repository under the label
  `cw-316`. It is not tracked here and must not be copied into this
  repository; a local pointer lives in `provenance.local/`.

## Mechanism retained

The upstream drain settles each outbox job with a helper whose order is:
write the job's terminal status (`published`), then write the immutable
per-attempt evidence file — with the evidence failure caught and
discarded so the reported outcome still reads success. The job
selection query only re-drains open jobs, so once the job is `published`
nothing retries it: the remote post exists, the attempt evidence does
not, and the drain reports success.

The retained boundary is the ordering among three obligations inside one
settlement: the remote side effect, the durable evidence for it, and the
job's terminal status. Remote success remains recognizable after the
crash (the publication row and the remote marker survive), so a correct
design can recover the evidence without reposting — the failure is that
the original code closed the job first and hid the gap.

Verified from primary evidence:

- The ordering and the swallowed failure are read directly from the
  offending revision `af1b2ae` (the review comment cites
  `projection-drain.ts:609`; the helper and the job-selection predicate
  were read at that head).
- No upstream test at that head exercises an evidence-write failure —
  the gap is confirmed, not assumed.
- A synthetic minimal reproduction (`repro/` in the private package)
  exercises the exact sequence — stage, publish, evidence-write
  failure, restart, re-drain — and reproduces all five expected
  observations: one remote post, terminal `published`, success outcome
  reported, nothing drainable after restart, zero evidence files.

The PR was still under review at capture. Four additional unfixed
findings on the same head (lease/admission interplay, older-head
pending publication, dry-run state mutation, stale-verdict
republication) are recorded in the package's candidate ledger
(`analysis/candidates.md`) as separate case candidates with their own
confidence levels; they are not this case's mechanism.

## Simplifications

- GitHub, review verdicts, the finding ledger, leases, check runs, and
  head signals are dropped. The skeleton is a small SQLite outbox, a
  fake remote that assigns identifiers and can fail transiently or
  permanently, and an evidence directory.
- Real crashes are replaced by store close/reopen between drains, and
  the evidence-write failure is injected deterministically, keeping the
  grader reproducible.
- The multi-projection kind set (comment, check run, signal, evidence
  artifact) is reduced to a single publication kind; the ordering
  boundary the defect lives on is unchanged.
- Dry-run non-mutation — a separate ledger candidate, unfixed at the
  same head — is excluded from this case so the case measures one
  mechanism.
- The upstream store is `node:sqlite`; the eval repository pinned
  Node 20 at capture, which predates `node:sqlite` (≥ 22.5) and forbids
  runtime dependencies. Repository issue #19 (toolchain upgrade to
  Node 24) resolved that constraint: the controls use `node:sqlite`
  like the upstream implementation, while the workspace leaves the
  durable-store mechanism to the agent's implementation.
- Post-capture upstream state (2026-10-25): the PR advanced to head
  `1595617` ("Address review findings, converge round 1"), which fixes
  BUG_0002 with evidence-first settlement — write the attempt record
  before the terminal settle, degrade to `failed` when it cannot
  persist, recover from the recorded publication or remote marker
  without re-posting. The PR is still `OPEN`/`UNSTABLE` with the
  `review-quality` check failing on the new head; the snapshot remains
  unconverged. The fix's direction matches this case's contract and
  does not change the modeled defect, which is captured at `af1b2ae`.

## Uncertainty

- The Devin Review finding (`BUG_0002`) is unfixed at capture; the
  merged-corrected ordering may differ from any control written later.
- Whether evidence-loss should surface as a failed run, a parked job,
  or a new recoverable state was never specified upstream, nor what a
  recovered record may claim. This case pins the contract: the gap is
  visible and recoverable (never a silent complete success), and
  recovery writes a reconciliation record — distinguishable from an
  original attempt record — that marks unreconstructable original
  response fields `unknown` rather than reconstructing them. Both are
  eval-side decisions, labeled as such here rather than presented as
  the original spec.
- The converge worker's session logs and consumption are not in the
  captured evidence (execution environment not found); the failure
  mechanism does not depend on them.

## Mode

Mode A (feature implementation): the workspace presents the pipeline
before the outbox exists; the task asks for the durable-publication
contract. Chosen over Mode B because the historical defect was a design
ordering error made while building the feature — Mode A measures the
same design judgment; Mode B would test repair of a named defect, a
different question.

A Mode B variant would hand the agent a starting state in which the
settle-then-evidence helper already exists plus one valid finding
("an evidence-write failure after a successful publish is reported as
success and unrecoverable"). That state is **synthetic**: no historical
revision was ever handed to an agent as work-in-progress, and building
it means planting the defect rather than extracting it. Any Mode B
work must label the starting state as synthetic, not historical.
