# Case workspace

Replace this with the starter repository the evaluated agent receives.

Requirements:

- It installs, builds, and passes its public tests on a clean checkout.
- It may lack the requested feature, but it must not fail because of unrelated
  broken dependencies or setup.
- It contains no grader, controls, provenance, incident identifiers, or
  historical solutions.
- Runtime dependencies are avoided; `npm test` builds with `tsc` and runs the
  public tests with `node --test`.
