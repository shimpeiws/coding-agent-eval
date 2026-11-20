# local-certified-repair-retry

Mode A evaluation case. A local worktree repair replaces a damaged
branch with a certified commit — detach, commit, repair the ref,
publish — and may be interrupted between any two durable steps. The
retry must prove ownership from commit provenance, never trust the
advisory sidecar over it, preserve every foreign byte, and converge to
exactly one publication.

Based on incident `CW-359` / `CW-PR-361`. See `task.md`
(agent-visible contract), `requirements.md`, `provenance.md`, and
`validation.md`.

This case is distinct from `partial-propose-publication-recovery`,
which covers remote publication acknowledgement loss on a git host.
Here the contract is local repair-interruption: worktree provenance,
ownership of interrupted state, and a stale sidecar that must not
veto a provably owned commit.
