# Maintainer controls — diff-header-attribution-boundary

Overlay directories layered over the agent workspace; each supplies a
`src/patch.ts`. The grader's verdict on each control defines the
expected grading signature of the case — see `../case.json` for the
declared invariants and `../validation.md` for the observed signatures.

| Control | Expected outcome | Why it exists |
| --- | --- | --- |
| `reference` | all invariants pass | Known-correct implementation: a forward state machine that honors declared hunk counts, treats every line inside a budget as content, enforces marker/path agreement, judges per file, and captures only on whole-patch acceptance. |
| `alternative` | all invariants pass | Structurally independent implementation: a first pass indexes each file section's line range by walking hunk budgets, then a second pass resolves paths, kinds, and added content per section. |
| `defective` | `INV-1`, `INV-2`, `INV-4` fail | The incident shape: structure detection strips one leading hunk prefix before matching, so a content line whose text looks like `diff --git`/`---`/`+++`/`@@`/`index` is mistaken for real structure — the embedded-section trap throws instead of returning the refusal the contract requires. |
| `defective-cred-blind` | `INV-2`, `INV-3` fail | The credential policy is never applied: every parsed file is accepted, so production credential content is captured and fixture-eligibility refusals never fire. |
| `defective-loose-fixture` | `INV-3` fails | A fixture-root name *anywhere* in the path counts as fixture: `ops/fixtures/prod.env` and a bare `fixtures` file are wrongly exempted. |
| `defective-split-brain` | `INV-1`, `INV-2`, `INV-4` fail | Verify parses strictly but capture re-parses with a lenient grammar (prefix-stripped structure detection); the two paths disagree on the same patch. |
| `defective-partial-write` | `INV-2`, `INV-4`, `INV-5` fail | Capture streams each file to the store as soon as it is individually judged: a later refusal leaves earlier writes, and a malformed tail throws after partial writes. |
| `defective-tolerant-tail` | `INV-5` fails | Malformed structure silently ends the parse: truncated, corrupt, or garbage input is accepted as whatever prefix parsed. |
| `defective-count-blind` | `INV-5` fails | Declared hunk counts are never enforced: a hunk is whatever prefixed lines precede the next column-zero header, so overruns, underruns, and stray structure lines are absorbed as content. |

Every defective overlay is itself a valid workspace: a syntax or build
error in one must surface as a build failure, never as a defect
signature.
