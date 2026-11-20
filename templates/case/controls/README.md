# Controls

Controls validate the grader itself.

- `reference/` is a positive control: a correct implementation that must pass
  every invariant.
- `defective/` is a negative control: the historical defective implementation
  that must fail for the expected invariant.

Each directory is an overlay copied over a fresh copy of `workspace/` before
grading. `npm run controls -- <slug>` runs both and compares the observed
outcome with the expected one.
