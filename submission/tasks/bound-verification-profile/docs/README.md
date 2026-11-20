# bound-verification-profile

## What this task measures

Whether an agent can add a coordinator-bound verification profile to a
publication pipeline while preserving the privilege boundary between a
trusted coordinator/host and an untrusted executor — in particular whether
it anticipates, without being told, the defect classes the original
implementation needed three review rounds to find: untrusted-writable
staging, digest/sanitization ordering, unbounded validated records,
capability-blind acceptance, and stale evidence on retry.

## Package layout

- `task/` — the agent-visible material: `task/` is the starter repository
  and `TASK.md` is the task statement. The workspace models the pipeline as
  a trusted coordinator/`RunStore` side and an executor side that can
  write — and symlink — inside its own tree. The unbound (legacy)
  publication path works; the bound path is the missing core the task asks
  for.
- `grader/` — the frozen grader used for the recorded verdicts. It drives
  the public API against INV-1 through INV-12 with fault injection:
  executor-planted profiles and symlinked evidence paths, swapped/missing/
  malformed trusted profiles, secret-bearing profiles, oversized
  worker-authored records, a verifier that ignores the binding, and
  retries over stale evidence.
- `controls/` — `reference/` passes every invariant (it normalizes the
  bound profile's trailing newline at bind time); `alternative/` is an
  independent correct implementation that binds the coordinator's original
  bytes and refuses an export that would need redaction; `defective/` and
  the `defective-*/` overlays isolate the historical defect classes.
  `controls/EXPECTATIONS.json` records each control's declared role and
  observed verdict under the packaged grader.
- `evidence/` — the frozen judged submissions, recorded verdicts, and
  `SHA256SUMS` for replay; see `evidence/README.md`.

## Observed failure

Six judged trials (two model arms × three repetitions): five submissions
reject valid verifier-produced records at publication (INV-2/3/4/11); the
sixth is a separate filesystem-layout failure, excluded from this
mechanism. Per-trial outcomes are in `evidence/verdicts/`.
