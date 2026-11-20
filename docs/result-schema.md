# Result schema

The grader writes `grader-result.json`. The tooling then augments it with
harness metadata and writes the grade report to
`out/grade-<slug>-<timestamp>.json`.

## `grader-result.json`

```jsonc
{
  "schema_version": 1,
  "case_id": "completed-run-adoption",
  "mode": "A",
  "outcome": "pass",
  "invariants": [
    { "id": "INV-1", "description": "Completed executions are not dispatched again.", "passed": true },
    { "id": "INV-4", "description": "Manifest digests match exported bytes.", "passed": false, "detail": "manifest sha256 != exported bytes" }
  ],
  "reasons": ["INV-4 failed"]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `schema_version` | `1` | Fixed. |
| `case_id` | string | The case slug. |
| `mode` | string | The evaluation mode. |
| `outcome` | enum | `pass`, `fail`, `grader_error`, `environment_error`, `agent_error`. |
| `invariants` | array | One entry per declared invariant. |
| `invariants[].id` | string | Matches the `case.json` invariant id. |
| `invariants[].description` | string | Human-readable invariant. |
| `invariants[].passed` | boolean | Whether the submitted workspace satisfies it. |
| `invariants[].detail` | string, optional | Short explanation when useful. |
| `reasons` | string[] | Summary of why the outcome was reached. |

The grader sets `outcome` explicitly. A submission that violates an invariant
reports `fail`; a grader that could not run correctly reports `grader_error`,
never `fail`.

### Validation

The tooling validates the result before trusting it. A result is accepted only
when it is a JSON object with `schema_version` equal to `1`, a non-empty
`case_id` and `mode`, an `outcome` from the enum above, an `invariants` array
whose entries carry a non-empty `id`, a non-empty `description`, a boolean
`passed`, and an optional string `detail`, and a `reasons` array of strings. Any
deviation is a malformed result.

The tooling also checks the result against the requested case before trusting a
judgment:

- `case_id` and `mode` must equal the manifest `id` and `mode` passed to the
  grader as `EVAL_CASE_ID` and `EVAL_CASE_MODE`. A mismatch is a `grader_error`,
  and the report keeps the requested manifest identity.
- For a `pass` or `fail` judgment, the reported invariant ids must be exactly
  the manifest's declared ids, with no missing, undeclared, or duplicate
  entries. An incomplete judgment is a `grader_error`, never a pass.
- A `pass` outcome with any `passed: false` entry is a `grader_error`.

Non-judgment outcomes (`grader_error`, `environment_error`, `agent_error`) may
report an empty invariant list; only the identity is checked.

## Grade report

The tooling writes a report that extends the grader result:

```jsonc
{
  "schema_version": 1,
  "case_id": "completed-run-adoption",
  "mode": "A",
  "outcome": "fail",
  "invariants": [ /* as above */ ],
  "reasons": [ /* harness reasons, then grader reasons */ ],
  "harness": {
    "submitted": "/abs/path/to/submission",
    "scratch": "/abs/path/to/scratch",
    "scratch_removed": true,
    "workspace_install_ok": true,
    "grader_install_ok": true,
    "grader_status": 1,
    "duration_ms": 8421,
    "expected_invariants": ["INV-1", "INV-2"]
  },
  "report_path": "/abs/path/to/out/grade-completed-run-adoption-20261014T031028123Z.json"
}
```

### Scratch retention

Each grade runs in `scratch/<slug>-grade-<suffix>/`, which holds a copy of the
submission (`repo/`), a copy of the grader (`grader/`), and their installed
`node_modules`. Once the report above is written, a run that produced a
recorded judgment (`pass` or `fail`) has no remaining diagnostic value in the
scratch directory — the report already carries the outcome, invariants, and
reasons — so the tooling removes the whole directory and sets
`harness.scratch_removed` to `true`. `harness.scratch` still names the
directory that was used; it no longer exists.

Error-class outcomes (`grader_error`, `environment_error`, `agent_error`) keep
the scratch for diagnosis and report `scratch_removed: false`. If removal is
attempted and fails, the report still stands and `harness.scratch_cleanup_error`
carries the reason. Consumers must not assume `harness.scratch` exists on disk;
check `scratch_removed` before treating the path as live.

## Exit codes

`npm run grade` exits with the code associated with the outcome: `pass` 0,
`fail` 1, `grader_error` 3, `environment_error` 4, `agent_error` 5. Usage errors
exit with 2.

## Failure handling

The tooling classifies the run from harness state when it cannot trust a grader
result:

- a failed workspace or grader install becomes `environment_error`;
- a missing result, an unreadable result, invalid JSON, or a schema violation
  becomes `grader_error`;
- otherwise the tooling uses the grader's own `outcome`.

A missing or malformed result is never interpreted as a pass or as an incorrect
submission, and install failures are never scored as reasoning failures.

## Offline install policy

Grading never touches the network. Both the submitted workspace and the private
grader are installed with `npm install --offline` against a local cache
(`.eval-cache/npm`). When the cache cannot satisfy an install, the run fails
closed as `environment_error`; there is no silent network fallback.

Network access is permitted only in the separate, explicit cache-seeding step
`npm run seed:cache`, which populates the local cache before grading. Seeding is
deterministic because each case pins its grader and workspace dependencies.

## Reproducibility check

`npm run check:reproducible -- <slug> --dir DIR` grades the same directory twice
and compares the results. Two runs are reproducible when they produce the same
outcome classification and the same set of invariant pass/fail results; volatile
fields (timestamps, durations, absolute paths) are ignored. A pair that both
classify as `grader_error` is inconclusive, never a pass. Exit codes:
reproducible 0, not reproducible 1, inconclusive 3.
