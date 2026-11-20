# Controls

- `reference/` is the positive control: a correct implementation that passes
  every invariant in `case.json`.
- `defective/` is the negative control: the historical defect. It must fail
  for the expected invariants.
- `alternative/` is an independent correct implementation used to confirm
  grader independence. It re-anchors concerns by locating the recorded
  anchor content inside the new snapshot instead of applying the
  comparison's line alignment, and folds entries into a new list rather
  than rewriting them in place.
- `defective-*/` are single-defect controls: each overlays the reference
  with exactly one defect and must fail the invariant that defect exposes.

Each directory is an overlay copied over a fresh copy of `workspace/` before
grading. `npm run controls -- finding-ledger-across-heads` grades every
declared control.

## What each control trips

| Control | Defect | Invariant(s) it fails |
| --- | --- | --- |
| `reference` | none | none |
| `alternative` | none | none |
| `defective` | combined historical defect: anchors treated as stable line numbers, an unavailable comparison collapsed to an empty diff, comments matched by marker text, and dedupe against all recorded entries | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 (INV-7 downstream: a deleted anchor is resolved, not marked outdated, so the resolve call set is wrong) |
| `defective-line-mapping` | the alignment is used only to detect a deleted anchor; a moved anchor keeps its recorded line | INV-1 |
| `defective-comparison-collapse` | an unavailable comparison is handled like an empty diff; every active entry is retired | INV-2 |
| `defective-resolved-dedupe` | new findings are deduplicated against every recorded entry, resolved and outdated history included | INV-4 |
| `defective-foreign-marker` | a concern's comments are located by scanning bodies for its marker, so foreign comments carrying the marker are resolved or marked outdated | INV-6 |
| `defective-same-anchor` | findings are matched to tracked entries by anchor alone, so distinct claims at one anchor collapse | INV-5 |
