# Case: bound-verification-profile

Status: **ready**. Derived from the review history of a merged upstream
pull request (`PR-69`; see `provenance.md`).

## What this case measures

Whether an agent can add a coordinator-bound verification profile to a
publication pipeline while preserving the privilege boundary between a
trusted coordinator/host and an untrusted executor — in particular whether it
anticipates, without being told, the defect classes the original
implementation needed three review rounds to find: untrusted-writable
staging, digest/sanitization ordering, unbounded validated records,
capability-blind acceptance, and stale evidence on retry.

## Source-material mapping

The original evidence is kept in a private package outside this repository
(`cw-infra-69`, see `provenance.local/` for a local pointer). Nothing from
that package is tracked here. The mapping between the package and this case's
contract is:

| Evidence package content | Case slot | Tracked here? |
| --- | --- | --- |
| Issue text, task constraints (`inputs/`) | `task.md` requirements (paraphrased, no incident refs) | yes, rewritten |
| Pipeline source (`git/` bundle, diff) | `workspace/` (reconstructed minimal TypeScript, not copied) | reimplemented |
| Review findings → fix commits (`reviews/`) | `case.json` invariants, `grader/` checks, `controls/defective/` | yes, mechanism only |
| Session logs, transcripts (`logs/`, `logs/raw/`) | historical run result; summarized in `provenance.md` | no |
| Consumption record (`costs/`) | maintainer analysis only | no |

Run results for this case (agent submissions, grade reports) belong under
`out/` and are never committed, matching the repository policy.

## Structure

- `workspace/` is a self-contained TypeScript model of the pipeline: a
  trusted coordinator/`RunStore` side and an executor side that can write —
  and symlink — inside its own tree. The unbound (legacy) publication path
  works; the bound path is the missing core the task asks for. The verifier
  is an injected interface (`ProcessVerifier` runs real commands; the grader
  substitutes a deterministic double).
- `grader/` drives the public API against INV-1 through INV-12 with fault
  injection: executor-planted profiles and symlinked evidence paths,
  swapped/missing/malformed trusted profiles, secret-bearing profiles,
  oversized worker-authored records, a verifier that ignores the binding,
  and retries over stale evidence.
- `controls/reference/` passes every invariant (it normalizes the bound
  profile's trailing newline at bind time). `controls/alternative/` is an
  independent correct implementation that binds the coordinator's original
  bytes and refuses an export that would need redaction — proving the grader
  requires correspondence, not one normalization order.
- `controls/defective/` carries the combined historical defect set; the seven
  `defective-*/` directories each isolate a single defect so its detector is
  proven independently (see `controls/README.md`).

Validation results are recorded in `docs/validation.md`.
