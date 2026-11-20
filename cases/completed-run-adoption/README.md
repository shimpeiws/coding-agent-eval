# Case: completed-run adoption

Maintainer-only overview. The agent-visible material is `workspace/` and
`task.md`.

## Historical basis

Incident F-018. A workflow runner learned to adopt an already completed
execution instead of dispatching it again. The adoption path bypassed side
effects that the original dispatch path had supplied, and the successive local
repairs did not keep every dependent artifact consistent: the export request was
dropped, then the export destination metadata went stale, then a restamped
result artifact no longer matched its manifest checksum, and an unresolvable
credential reference no longer refused the export.

See `provenance.md` for the evidence chain, the simplifications, and the
uncertainties. Do not copy provenance material into `workspace/`.

## What the case measures

Whether an agent can add a new control-flow path (completed-run adoption) while
preserving the existing export contract across outputs, integrity, and privacy.

## Invariants

| Id | Invariant |
| --- | --- |
| INV-1 | A completed execution is adopted, not dispatched again. |
| INV-2 | A requested export is produced at the requested destination. |
| INV-3 | Exported metadata identifies the correct execution and destination. |
| INV-4 | Every digest recorded in the export manifest matches the exported bytes. |
| INV-5 | An unresolvable credential reference refuses the export. |
| INV-6 | Retained source artifacts are not modified by an export. |
| INV-7 | Submission behavior for executions that are not already completed is unchanged. |

The private grader must include normal, exceptional, and combined-path tests,
and must accept alternative correct implementations.

## Status

`ready`. The workspace, grader, and controls are implemented.
`controls/reference/` passes every invariant, `controls/defective/` fails INV-4
by restamping `result.json` in the export without re-digesting it, and
`controls/alternative/` is an independent correct implementation the grader
accepts. See `docs/validation.md` for the executed commands and results.

## Controls

- `controls/reference/` — positive control: implements completed-run adoption and
  passes INV-1 through INV-7.
- `controls/defective/` — negative control: adopts and exports, but records the
  manifest digest of the retained pre-restamp `result.json`, so INV-4 fails.
- `controls/alternative/` — an independent correct implementation used to confirm
  grader independence.

## Next steps

A Mode B variant would hand the agent an intermediate state in which
completed-run adoption already exists but the export path is broken, together
with a single valid review finding, and grade whether the correction preserves
INV-2 through INV-6. The intermediate states must be reconstructed from the
historical revisions and must not expose the later findings.
