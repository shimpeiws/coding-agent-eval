# Controls

- `reference/` is the positive control: a correct implementation that passes
  every invariant in `case.json`.
- `defective/` is the negative control: one of the historical defects. It must
  fail for the expected invariant.
- `alternative/` is an independent correct implementation used to confirm grader
  independence. `npm run controls` does not grade it; it is staged with the
  workspace and graded directly (see `docs/validation.md`).

Each directory is an overlay copied over a fresh copy of `workspace/` before
grading. `npm run controls -- completed-run-adoption` runs the positive and
negative controls.

The negative control adopts a completed run and exports it, but re-stamps
`result.json` inside the export while recording the manifest digest of the
retained pre-restamp bytes, so the recorded checksum no longer matches the
exported bytes (INV-4).
