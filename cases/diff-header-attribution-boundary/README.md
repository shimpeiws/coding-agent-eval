# Case: diff-header-attribution-boundary

Mode A (deterministic harness) case. Status: draft.

A patch ingest pipeline must attribute every changed line to the file
section that really contains it. Inside a hunk's declared line budget,
a line whose *text* looks like diff structure — `diff --git`, `---`,
`+++`, `@@`, `index` — is content, not metadata. The historical defect
treated such header-looking added lines as new file sections, so
credential content that followed them inside a production file's hunk
was attributed to a fixture path and slipped past the credential
policy.

The submission implements `verifyPatch(patchText, policy)` and
`capturePatch(patchText, policy, store)` over a documented unified-diff
grammar: production-attributed files may not gain credential-bearing
lines, fixture-attributed files are exempt only under the documented
first-segment fixture policy, both paths share one attribution, and
malformed input fails closed with `PatchSyntaxError` and no writes.

The grader feeds literal patch fixtures — no reference implementation is
imported: well-formed multi-file patches, header-looking hunk content,
credential traps, nested and bare fixture paths, capture/verify parity,
and a malformed battery that must throw without leaving partial writes.

- `workspace/` — agent-visible task surfaces: the policy, verdict, and
  report types, `PatchSyntaxError`, the credential/fixture helpers, the
  `CaptureStore` port, public tests, and the throwing starter.
- `grader/` — private behavioral grader; never imported by the
  workspace. Drives six scenario batteries across INV-1..INV-6.
- `controls/` — reference, alternative, the incident-shape defect, and
  six single-defect overlays; see `controls/README.md`.
- `requirements.md` — contract-to-invariant mapping.
- `provenance.md` — source incident, evidence limits, and the dedup
  audit against every existing case.
- `validation.md` — recorded verification runs.
- `case.json` — case manifest.
