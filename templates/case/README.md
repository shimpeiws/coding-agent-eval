# Case template

Copy this directory to `cases/<slug>/` and fill in each part.

1. Rename `id` in `case.json` to the case slug and set `incident`, `mode`, and
   the invariant list. `mode` is required and must be `"A"` or `"B"`.
   - For Mode A, set `"mode": "A"` and delete `intermediate_state` and
     `review_finding`; a Mode A manifest must not declare them.
   - For Mode B, keep `"mode": "B"` and fill in `intermediate_state` and
     `review_finding`. Include the delivered finding's correction in the
     declared invariant list. Create `intermediate/<state-id>/` with
     `fixture.json`, `overlay/`, and `manifest.json` as described in
     `docs/case-design.md`.
2. Replace `task.md` with the agent-visible task statement. A Mode B task
   contains the original task contract plus exactly one review finding (its
   claim and anchor); it contains no other findings or correction history.
3. Build `workspace/` into a self-contained starter repository whose public
   tests pass. For Mode B, regenerate it from the tracked fixture and confirm
   the finding still reproduces.
4. Implement `grader/` so it evaluates the declared invariants and writes a
   `grader-result.json`. A Mode B grader checks the reported defect, the
   preserved original task contract, and dependent regressions. Report the
   finding-correction check under one of the declared invariants and report
   exactly those ids; the harness rejects an extra finding id such as
   `FINDING-1` as a `grader_error`.
5. Add the positive control under `controls/reference/` and the negative control
   under `controls/defective/`.
6. Fill in `provenance.md` with the historical basis, retained aspects,
   simplifications, uncertainty, and mode details.
7. Set `status` to `ready` once the validation checklist in
   `docs/case-design.md` passes, and record the results in
   `docs/validation.md`.

To create a Mode B variant of an existing Mode A case, add a separate case
directory (for example `<slug>-mode-b/`) instead of changing the existing
case's `mode`. Record the source case slug in the Mode B provenance.
