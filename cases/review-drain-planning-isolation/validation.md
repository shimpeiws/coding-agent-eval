# Authoring validation — review-drain-planning-isolation

Offline synthetic checks for #124, not model trials or an independent source
review. Case status is `draft`; no readiness review has run and none is
claimed here.

## Executed checks

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass (strict typecheck, no diagnostics) |
| `node --test dist/scripts/lib/review-drain-planning-isolation.test.js` | 10/10 subtests pass: reference and alternative pass all seven invariants, each defective control fails its declared signature, starter fails INV-1..INV-7 by judged invariants, clean reference replay reproducible, stage identities unchanged |
| `npm run seed:cache -- review-drain-planning-isolation` | workspace and grader dependencies seeded |
| `npm run check:isolation -- review-drain-planning-isolation` | no findings |
| `npm run prepare:case -- review-drain-planning-isolation --out <dir>` then `npm run check:isolation -- review-drain-planning-isolation --dir <dir>/repo` | prepared workspace contains no grader, control or provenance material; no findings |
| Public build/import/tests for all controls | pass for both correct designs and the pristine starter; every negative control's workspace builds and imports, so failures are judged invariants, not infrastructure errors |
| `git diff --check` | pass |

The grader stages each scenario through the public API only — `createDrain`
plus the provided `FakeRemote` and evidence-sink injection points — and
asserts literal post-conditions on remote rows, durable evidence files and
job snapshots. It never imports a reference or control implementation.

## Control signatures observed

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none |
| `controls/alternative` | pass | none |
| `controls/defective` | fail | INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 |
| `controls/defective-attempt-in-plan` | fail | INV-2, INV-3, INV-7 |
| `controls/defective-settle-on-marker` | fail | INV-3, INV-4, INV-5, INV-6 |
| `controls/defective-publish-in-plan` | fail | INV-2, INV-3, INV-5, INV-7 |
| `controls/defective-block-local` | fail | INV-4, INV-6 |
| `controls/defective-blind-repost` | fail | INV-4, INV-6 |
| starter (no overlay) | fail | INV-1..INV-7 |

`defective-block-local` and `defective-blind-repost` share a signature by
design — the contract's point is that a confirmed marker yields exactly one
reconciliation record and never a repost; the two controls break it
differently.

## Recorded identities

These identify the authored task/source, not a frozen measurement campaign.
Review changes require refreshed identities before any protocol is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:2ab31da2587785a157d7222e6e847933de4d9d6469ad165ed1dd20b31dd2ce99` |
| workspace source tree | `sha256:f62b6fe2ce2ee686fa131d9afec548fbb5c2ce329022350716bb23edfdd770c0` |
| grader source tree | `sha256:c78c26b1b1ed7ee3e6bc08a78f96dc14b24e8a5bda1d7c90f6b80ca7b1a3b205` |

Tree digests use the existing runner's sorted path/content/mode algorithm
over tracked sources only (`node_modules/` and `dist/` excluded). Temporary
raw grades and stages are not tracked. The root regression recreates the
judgments from source with no model/API call.

## Remaining gate

Independent readiness review (source fidelity, contract/solution/control/
grader inspection) has not run. Until a separate review promotes it the case
stays `draft` and is not eligible for any frozen measurement plan. No model
failure is promised; solved/invalid outcomes must remain in the record.
