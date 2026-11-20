# CI change classification

`ci.yml` runs on `pull_request`, a weekly `schedule`, and
`workflow_dispatch` — there is no `push` trigger, because the full-corpus
`npm test` is the dominant cost. The `classify` job scopes the changed
paths once and routes the case matrix from that single decision. The
decision logic is implemented in `scripts/lib/ci-classify.ts` (unit tests
in `ci-classify.test.ts`) and the job-result contract is enforced by
`scripts/lib/ci-gate.ts` (`ci-gate.test.ts`). This document is the
normative description; the tests are the executable specification.

## Mode

The only mode is `full`. Every run executes `classify`, `root`,
`submission`, the `case` matrix (when slugs are selected), and `gate`.
The mode field is retained in the classifier output contract so an
unrecognized or malformed mode still resolves to `full` with every case
slug rather than silently narrowing verification.

## Case-matrix scoping

For `pull_request` runs `planSlugs` scopes the matrix: shared tooling
(`scripts/` non-test, `runner/`, `templates/`, `package*.json`,
`tsconfig*.json`) selects every case; per-case regression tests
(`scripts/lib/<slug>.test.ts`) delegate to that case's matrix slot; other
paths scope the matrix to the touched `cases/<slug>` directories that
exist. `.github/` and `docs/` changes do not fan out the matrix on PRs.
Scheduled and dispatched runs always select all cases.

## Diff collection

- `pull_request`: merge-base of `origin/<base_ref>` and `HEAD`, then the
  union of the net `git diff <mb> HEAD` and every non-merge commit diff in
  `<mb>..HEAD` (`git log --no-merges --name-status`). This covers all PR
  commits, including intermediate changes that a net diff alone could hide.
- `schedule` / `workflow_dispatch`: no diff is consulted; the run is always
  `full` with every case slug.
- Ranges longer than `MAX_RANGE_COMMITS` (1000) commits are not enumerated;
  they fall back to `full` with all slugs.

Renames and copies are evaluated on **both** the source and destination
paths (`git diff --name-status -M -z` records carry both). Deletions
count as changes to their path.

### Fallbacks (never narrow verification silently)

Every one of these resolves to `mode=full` with all case slugs, and the
classify step records the reason in the job summary:

- `origin/<base_ref>` missing (a best-effort fetch is tried) or no merge
  base for the PR;
- any `git` command failing, diff/log output that does not parse, or
  classifier output that is not the expected JSON shape —
  `normalizePlan` (`ci-classify.js normalize`) re-validates `mode` and
  `slugs` atomically before the workflow emits outputs, so an
  unrecognized mode resolves to `full` with every case slug rather than
  inheriting a partial slug list;
- the `npm ci`/`tsc` toolchain failing inside the classify job itself;
- an unrecognized `github.event_name`.

If the `classify` job itself fails, `gate` fails the run: full CI could
not be launched, which is a failure, not a pass.

## The `gate` job and required checks

`gate` is the only job that always runs (`if: always()`,
`needs: [classify, root, submission, case]`). It executes
`scripts/ci-gate.ts`, a unit-tested encoding of the expected-result table:

- `classify` must succeed.
- `root` and `submission` must succeed.
- `case` must succeed when slugs are selected and skip when they are not.
- Any `failure`, `cancelled`, or `neutral` result, any unexpected skip, or
  a missing/invalid `mode` fails the gate.

### Branch protection / ruleset migration

Require exactly these check names and nothing else from these workflows:

- `gate` (ci.yml) — the aggregate contract above.
- `gitleaks` (secret-scan.yml) — scans every push and pull request with
  `fetch-depth: 0`.

The individual job names (`classify`, `root`, `submission`, `case`) are
internal: `case` legitimately skips when no slugs are selected, so
requiring it would leave a required check pending on docs-only PRs.
Because `gate` always runs — it is not path-filtered — there is no
configuration in which an intended skip leaves a required check pending.

## Safety scans

- Every push and pull request: `secret-scan.yml` (gitleaks).
- `full` runs: the `submission` job keeps `check-submission`
  (confidentiality scan of the `submission/` staging tree, manifest
  validation, digests, evidence checksums, task isolation), the
  deterministic ZIP pack, and the offline replay smoke.

## Cost accounting

Runner minutes are the sum of per-job wall durations on `ubuntu-latest`
(1× multiplier); the run's wall-clock time is reported separately because
jobs run in parallel. The per-PR path runs only the shared tooling suite
plus the affected case matrix — the full-corpus `npm test`
(prepare/install/build/public-test of every case workspace) runs only on
the weekly schedule and manual dispatch. Retries (`gh run rerun`) and
cancelled attempts are listed per run.
