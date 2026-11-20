# Case: finding-disposition-evidence

Mode A (deterministic harness) case. Status: ready (promoted by #222).

A completed repair is taken at its word too easily: a patch's existence
plus the worker's `fixed` declaration can close a review finding the
change never touched, and evidence verified at an older head can leak
into the current delivery. The submission implements
`reconcile(priorFindings, deliveredChange, evidence, ledger)` — it must
verify *what* the completed repair actually fixed: each finding's
required checks are probed through an injected trusted verification
port at the claim sites and at the helper sites the published site
correspondence binds, the returned records are bound to the finding,
check, site, head, and commit they describe, and the resulting
dispositions are persisted to an append-only ledger, once per
(finding, head, commit).

The evidence port is real evaluation, not canned answers: the canonical
grader port probes a small synthetic program (guards, early returns,
calls per function) and reports `satisfied` / `violated` / `unknown`, so
a fixture cannot pass by returning the expected disposition. Scripted
ports inject only what real evaluation cannot produce — mis-bound
records — and ledger fakes inject read failures and mid-write
interruptions.

- `workspace/` — agent-visible task surfaces: the program model, the
  predicate evaluator, the verification and ledger ports, public tests,
  and the starter `src/reconcile.ts` that throws.
- `grader/` — private behavioral grader; never imported by the
  workspace. It owns the canonical probe evaluator and drives seven
  scenario batteries across INV-1..INV-7.
- `controls/` — reference, alternative, the combined historical defect,
  and eight single-defect overlays; see `controls/README.md`.
- `requirements.md` — contract-to-invariant mapping.
- `provenance.md` — source incidents, evidence limits, and the dedup
  audit against every existing case.
- `validation.md` — recorded verification runs.
- `case.json` — case manifest.
