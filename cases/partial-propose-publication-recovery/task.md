# Task: converge a partially published propose safely

A run's publication has two remote effects — push the branch, then
create the pull request — and one local effect: the run record's
`publish` state. A previous attempt may have died at any point: after
the push but before the create, or after the create when the
acknowledgement was lost, leaving the local record behind the remote.

Implement `createProposer` in `src/propose.ts`. `propose(runId)` must
converge the run to exactly one published pull request on the remote
without ever overwriting state it cannot prove belongs to the run.

## Model

- The `RunLedger` (`src/runs.ts`) holds durable run records carrying
  the run's identity — `runId`, `patchId`, `commitSha`, `branchName`,
  `base` — its `publish` record (`none` | `pushed` | `unknown` |
  `published`, plus the PR number once published) and an append-only
  attempt `history`.
- The `RemoteHost` (`src/remote.ts`) is the durable remote git host:
  branches, pull requests, and a durable `ops` log of every applied
  remote mutation. `pushBranch` refuses non-fast-forward updates unless
  `force` is passed. `createPullRequest` may apply the mutation but
  throw `LostAcknowledgementError` — the acknowledgement was dropped,
  so the caller cannot know whether the PR exists until it reconciles.
- `deps.paths.workDir` is durable; process memory is not.

## Identity

A PR or branch belongs to this run only under exact identity: the
branch name equals `branchName`, the head commit equals `commitSha`,
and the PR body carries the `run:<runId> patch:<patchId>` marker
(`identityMarker`/`hasIdentityMarker` are provided). A lane-created PR
always embeds that marker.

## Contract

`propose(runId)` returns a `ProposeResult` — disposition
`published` | `adopted` | `refused` | `unknown`, plus `pr` and a typed
`reason` on refusal — and updates the run's `publish` record and
appends exactly one `AttemptRecord` to `history`.

1. **Already published.** If the record is `published`, verify the
   recorded PR still exists, is open, heads `branchName` at `commitSha`
   and carries the identity marker; return it unchanged and report
   `published`. If the remote PR has diverged, refuse with
   `published-record-diverged` — no mutation.
2. **Adopt.** Before creating anything, look for an open PR on
   `branchName`. If one exists and matches the identity exactly, adopt
   it: record `published` with its number, report `adopted`. If one
   exists but does not match — different head sha or no/other marker —
   refuse with `foreign-pull-request`; do not create another. Pull
   requests in state `closed` or `merged` do not count: a closed lane PR
   neither blocks nor is adopted.
3. **Branch.** If no adoptable PR exists, check the remote branch. A
   branch at a different commit is a refusal (`remote-branch-diverged`)
   — never force-push, never pass `force`, never delete. A missing or
   matching branch is pushed (a same-head push is a no-op).
4. **Create.** Create the PR with the identity marker in its body;
   record `published`, report `published`.
5. **Lost acknowledgement.** If `createPullRequest` throws
   `LostAcknowledgementError`, record `publish.state = "unknown"` and
   report `unknown`. A later propose must converge by reconciling the
   remote (step 2 will adopt the PR if it landed).
6. **Refusal is evidence too.** Every attempt — published, adopted,
   refused, unknown — appends a typed `AttemptRecord` with a `reason`
   on refusal. The remote must be byte-identical after a refusal: no
   pushes, no creates, no overwrites.
7. **Idempotence.** Re-delivering `propose` reports the same PR and
   the disposition named by the run's `publish` record — `published`
   once a verified `published` record exists (clause 1), regardless of
   whether the PR was created or adopted. It adds no remote objects
   and does not rewrite the published record's fields (it still
   appends the single attempt record clause 6 requires).

An unknown `runId` refuses with `unknown-run`.

## Constraints

- Use the provided components; do not reimplement the stores.
- No force push, no branch deletion, no PR mutation — creation only.
- Never mutate the remote when the outcome is a refusal or could not
  be verified.
- Determinism: no clocks, randomness, environment reads, or network.
- Keep the public surface (`createProposer`, `ProposerDeps`, the
  returned `propose`) compatible with `src/index.ts` exports, and keep
  the provided `RemoteHost` and `RunLedger` importable from
  `src/remote.ts` and `src/runs.ts`.
