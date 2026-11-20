# Provenance — partial-propose-publication-recovery

Maintainer-only. Never copied into an agent workspace.

- Incident: `CW-307` — a private upstream issue recording a live
  reproduction. No URLs are recorded; the upstream repository is private
  and this repository may become public. No upstream run or PR
  identifiers are reproduced anywhere; the workspace and every scenario
  use fresh synthetic ids.
- Source access: the full issue body was read directly at authoring
  time; it carries no comments. Linked PR diffs and review snapshots
  were not fetched; the mechanism below is read from the issue's own
  description.
- Selected for implementation in the #144 discovery batch (ranked
  candidate; implementation issue #149).

## Mechanism retained

Upstream, `df-tool propose` publishes a run's branch and then creates
its pull request. In the pinned implementation a successful push
followed by a failed `pr create` leaves a remote branch and a failed
local record, and re-running the command "tries to create the local
branch again and cannot resume". A lost SSH acknowledgement after a
successful PR creation can also cause a retry to "overwrite the posted
record with a refusal".

The issue's safe-retry contract, retained here:

- Repeating a successful propose returns the same PR and preserves its
  posted record.
- After a push succeeds and PR creation fails or its acknowledgement is
  lost, a retry reuses the existing branch only when commit and
  run/patch identity match; otherwise it refuses without mutation.
- A matching pre-existing PR is adopted and recorded, never duplicated.
- An unrelated branch or PR under the requested name is refused; no
  force push, no duplicate PR.

## Simplifications

- GitHub, SSH transport and the real `gh` CLI are dropped. The model is
  a durable fake remote host (branches, PRs, an applied-op log) plus a
  durable local run ledger.
- The lost acknowledgement is modeled deterministically: the remote
  fake applies the `create-pr` mutation but throws
  `LostAcknowledgementError` while scripted faults remain. This makes
  the "mutation landed, ack dropped" residual state reproducible
  inside one process lifetime.
- The identity tuple (`runId`, `patchId`, `commitSha`, `branchName`)
  and the `run:<id> patch:<id>` body marker are eval-synthetic: the
  issue says "exact run/patch/commit identity" without pinning a
  serialization. The task states the format openly.
- Dispositions (`published`/`adopted`/`refused`/`unknown`) and the
  refusal-reason vocabulary are eval-synthetic: the issue requires
  refusal without mutation and preserved records, not specific names.
- The append-only attempt history is the observable form of "preserve
  the posted record": every attempt leaves a typed entry an operator
  can enumerate. Seq numbering (not timestamps) keeps it
  deterministic.
- Idempotent replay (INV-7) is not an upstream requirement; it is
  added because propose may be re-run at-least-once after any
  interruption and dedup is part of the safe-retry contract.
- Non-open pull requests are outside the modeled contract: the task
  declares `closed`/`merged` PRs neither adoptable nor foreign
  blockers, matching the provided `findPullRequestsByHead` helper,
  which lists open PRs only. The source issue does not discuss closed
  PRs.
- Marker matching is pinned by the provided `hasIdentityMarker`
  helper (exact compound `run:<id> patch:<id>` substring). Whether an
  upstream implementation parses or merely embeds a marker is
  unspecified; the case fixes one deterministic semantics through the
  helper the contract tells submissions to use.

## Uncertainty

- Whether upstream's retry verifies a seeded PR's marker/identity
  fields or only head/base/branch is not specified; the case pins
  exact identity (branch + commit + marker) openly in `task.md`.
- Whether upstream distinguishes "adopted" from "published" in the
  result is unknown; the case reports both dispositions separately
  because the lost-ack path needs the distinction to be observable.
- Post-capture upstream state is unknown: the issue records the
  desired contract, not necessarily a merged implementation. The
  defective control models the described pre-fix behavior — blind
  re-run, branch-exists hard error, record overwrite — not upstream's
  final patch.
