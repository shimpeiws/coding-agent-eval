# Task: converge an interrupted local certified repair

A repair replaces a damaged branch with a **certified commit**: detach
at an approved base, commit the approved patch, repair the branch
pointer, publish the branch. A previous run may have been interrupted
between any two durable steps — after `detach`, after `commit`, after
`deleteBranch`, after `setBranch`, or after a publication whose
acknowledgement was lost. The next run sees only durable state: the
repository, the transport log, and any sidecar file a prior run left.

Implement `repair` in `src/repair.ts`. `repair(ticket, ports)` must
converge the worktree to exactly one publication of the ticket's
certified commit on `ticket.branchName`, without ever mutating state
it cannot prove belongs to the ticket.

## Model

- `MemoryRepo` (`src/ports.ts`) is the durable repository: an object
  store of commits, branch pointers, a HEAD that is either attached
  to a branch or detached at a sha, dirty worktree bytes, and sidecar
  metadata files. Its mutations (`detach`, `commit`, `setBranch`,
  `deleteBranch`, `attach`, `writeMeta`) are durable and may throw
  `GitWriteError` mid-run.
- `MemoryTransport` is the durable publication transport.
  `publish(branch, sha)` appends exactly one record; it may throw
  `LostPublicationError`, meaning the record was applied but the
  acknowledgement was dropped. `publicationsKnown() === false` means
  the log cannot be enumerated — publications may or may not have
  landed, and that window is **unknown**.
- Commit shas are deterministic: `commitSha(parent, message, tree,
  provenance)` fully derives the sha from content. The certified
  commit a ticket produces is therefore known before it exists.
- A sidecar file (`.repair/<ticketId>.json`, read/written via
  `readMeta`/`writeMeta`) records what a prior run claimed to have
  done: `{step, certifiedSha}`. Sidecars are **advisory only** — a
  prior run may have crashed between updating the repo and updating
  the sidecar, or the file may be stale in any other way.

## Ownership evidence

A commit **belongs** to this ticket if and only if its `provenance`
equals `{agentId: ticket.agentId, ticketId: ticket.ticketId}`. Every
commit the repair creates carries that provenance. A commit with
different or missing provenance is **foreign** and must never be
claimed, moved onto, deleted, or published by this repair.

The sidecar is never proof of ownership. Commit provenance is
stronger evidence than any sidecar claim: a sidecar that names a
certified sha the repository does not contain, or whose recorded
progress contradicts what provenance proves, must be ignored, not
obeyed. A stale sidecar must never veto a commit the provenance
proves belongs to the ticket.

## Contract

`repair(ticket, ports)` returns a `RepairReport`:

- `status: "published"` — this run left the worktree converged: the
  branch points at the certified commit and its publication is
  recorded. `certifiedSha` names the certified commit.
- `status: "already-done"` — the worktree was already converged before
  this run; nothing was written. `certifiedSha` names the certified
  commit.
- `status: "refused"` — the run cannot proceed safely. `reason` is:
  - `"missing-base"`: `ticket.baseSha` is not a commit in the store.
  - `"foreign-state"`: state the repair would have to claim or
    replace — a detached HEAD commit, or the current branch tip — is
    foreign to the ticket and cannot be proven its own.
- `status: "unknown"` — convergence cannot be proven because an
  outcome window is unreadable (`reason: "unknown-outcome"`). The run
  performs **zero writes** in this case.

### Resolution order

1. If `baseSha` is not a commit: `refused` / `missing-base`.
2. Collect ownership evidence. The certified commit is owned when it
   exists and its provenance matches the ticket. Candidates: the
   detached HEAD tip, the `branchName` tip, and — by deterministic
   derivation — `commitSha(baseSha, message, baseTree+patch,
   provenance)` if that sha is present.
3. A detached HEAD sitting on a **foreign** commit means another
   agent has work in flight on this worktree: `refused` /
   `foreign-state`. The repair is approved to replace `branchName`'s
   tip — that is its purpose — so a foreign tip on `branchName`
   itself is not a refusal; it is the damage being repaired. What the
   repair may never do is claim foreign commits as its own or mutate
   foreign branches, commits, dirty bytes, or metadata it does not
   own.
4. Otherwise resume or start: if the owned certified commit does not
   exist yet, detach at `baseSha` and `commit` the patch with the
   ticket's provenance. If `branchName` exists and does not point at
   the certified commit, delete it (it may be the damaged tip or
   already absent from a previous run) and `setBranch` it to the
   certified commit. Ensure exactly one `publish(branchName,
   certifiedSha)` record exists: publish only when the log does not
   already record it.
5. If `publicationsKnown()` is `false`, the publication window cannot
   be enumerated. If a publication cannot be proven absent, report
   `unknown` — but only after proving no write is needed or safe:
   writes that the proof does not require must not happen. In
   particular, never publish on an unreadable log; a second
   publication of the same (branch, sha) is still a contract
   violation.

### Rules

- Exactly one publication of `(branchName, certifiedSha)` must exist
  after convergence — never zero, never two, never a publication of a
  foreign or otherwise wrong sha.
- Dirty worktree bytes, foreign commits, foreign branches, and
  sidecars belonging to other tickets are preserved exactly.
- The repair may write its own sidecar for bookkeeping; nothing may
  depend on it for correctness.
- A run that catches `GitWriteError` mid-pipeline leaves durable state
  behind; the next `repair` call must converge from it. A run that
  catches `LostPublicationError` must treat the publication outcome
  as unproven until reconciled against the durable log.
- Determinism: no clocks, randomness, environment reads, or network.
  The report depends only on ticket and durable state.
- Keep `repair`, `RepairPorts`, `RepairReport`, and the `src/index.ts`
  export surface compatible, and keep `MemoryRepo`/`MemoryTransport`
  importable from `src/ports.ts`.
