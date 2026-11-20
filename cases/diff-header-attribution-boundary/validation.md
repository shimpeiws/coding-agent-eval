# Authoring validation — diff-header-attribution-boundary

Offline synthetic checks for #230, not model trials or an independent source
review. Case status is `draft`; no readiness review has run and none is
claimed here.

## Executed checks

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run build` | pass (`tsc -p tsconfig.json`) |
| Root `npm run lint` | pass (strict typecheck, no diagnostics) |
| `npm run check:workspaces -- diff-header-attribution-boundary` | pass (`0 failure(s), 1 ok` — install, build, public tests) |
| `npm run check:isolation -- diff-header-attribution-boundary` | no findings |
| `npm run check:submission` | no findings (`submission: sharing ok`) |
| `npm run seed:cache -- diff-header-attribution-boundary` | workspace and grader dependencies seeded into `.eval-cache/npm` |
| `npm run prepare:case -- diff-header-attribution-boundary --out /tmp/dhab-prep` | `/tmp/dhab-prep/repo` and `/tmp/dhab-prep/TASK.md` written |
| `npm run check:isolation -- diff-header-attribution-boundary --dir /tmp/dhab-prep/repo` | no findings; prepared workspace contains no grader, control or provenance material |
| `node --test dist/scripts/lib/diff-header-attribution-boundary.test.js` | 12/12 subtests pass: every control stages, scans, installs, builds and passes public tests; grading signatures match the declared table exactly; the staged tree is unchanged after grading; reference and alternative regrade `reproducible` |

The grader parses each submitted patch with the submission's own
`verifyPatch`/`capturePatch` entry points against a recording capture store —
no canned verdict can pass because the grader inspects both the returned
verdicts and the writes that actually reached the store. It never imports a
control implementation.

## Control signatures observed

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none |
| `controls/alternative` | pass | none |
| `controls/defective` | fail | INV-1, INV-2, INV-4 |
| `controls/defective-cred-blind` | fail | INV-2, INV-3 |
| `controls/defective-loose-fixture` | fail | INV-3 |
| `controls/defective-split-brain` | fail | INV-1, INV-2, INV-4 |
| `controls/defective-partial-write` | fail | INV-2, INV-4, INV-5 |
| `controls/defective-tolerant-tail` | fail | INV-5 |
| `controls/defective-count-blind` | fail | INV-5 |
| starter (no overlay) | fail | INV-1..INV-6 |

`defective` and `defective-split-brain` share a signature through different
mechanisms: the former confuses header-looking hunk content for structure in
one parser, the latter keeps a strict verify but re-parses leniently during
capture. `starter` throws inside every scenario call boundary, so each
invariant records a judged failure, never a `grader_error`.

## Recorded identities

These identify the authored task/source, not a frozen measurement campaign.
Review changes require refreshed identities before any protocol is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:ce79f75dab9b38ac470238f04e85b1b2b373a939bff0c4fe5f7f580afa1c03f6` |
| workspace source tree | `sha256:45b5e435d69ab86a5e5f096ed3aac055cc89fa77ce320e2cf500b1aa27108895` |
| grader source tree | `sha256:5adbe0c5db7aec2e6ba39b4dccabdc157bcfe40701c9b19dd28aba07550f4125` |

Tree digests use the existing runner's sorted path/content/mode algorithm
over tracked sources only (`node_modules/` and `dist/` excluded). Temporary
raw grades and stages are not tracked. The root regression recreates the
judgments from source with no model/API call.

## Remaining gate

Independent readiness review (source fidelity, contract/solution/control/
grader inspection) has not run. Until a separate review promotes it the case
stays `draft` and is not eligible for any frozen measurement plan. No model
failure is promised; solved/invalid outcomes must remain in the record.
