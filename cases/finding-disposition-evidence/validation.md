# Authoring validation — finding-disposition-evidence

Offline synthetic checks for #206, not model trials or an independent source
review. Case status is `draft`; no readiness review has run and none is
claimed here.

## Executed checks

| Command / check | Observed outcome |
| --- | --- |
| Root `npm ci --prefer-offline` | pass (`found 0 vulnerabilities`) |
| Root `npm run lint` | pass (strict typecheck, no diagnostics) |
| `npm run check:workspaces -- finding-disposition-evidence` | pass (`0 failure(s), 1 ok` — install, build, public tests) |
| `npm run check:isolation -- finding-disposition-evidence` | no findings |
| `npm run seed:cache -- finding-disposition-evidence` | workspace and grader dependencies seeded into `.eval-cache/npm` (run before `prepare:case`, which installs `--only-if-cached`) |
| `npm run prepare:case -- finding-disposition-evidence --out /tmp/fde-prep` | `/tmp/fde-prep/repo` and `/tmp/fde-prep/TASK.md` written |
| `npm run check:isolation -- finding-disposition-evidence --dir /tmp/fde-prep/repo` | no findings; prepared workspace contains no grader, control or provenance material |
| Root `npm run build` | pass |
| `node --test dist/scripts/lib/finding-disposition-evidence.test.js` | 13/13 subtests pass: every control stages, scans, installs, builds and passes public tests; grading signatures match the declared table exactly; the staged tree is unchanged after grading; reference and alternative regrade `reproducible` |
| Public build/import/tests for all controls | pass for both correct designs and every defective overlay; the starter fails INV-1..INV-6 by judged invariants — `reconcile` throws inside the scenario call boundary, so each invariant records a judged failure, never a `grader_error` |

The grader owns the canonical verification port over its synthetic program
snapshots — probes really evaluate guards, early returns and calls, so a
submission cannot pass by returning canned dispositions — and scripted
ports inject only what real evaluation cannot produce (mis-bound records).
It observes dispositions, reasons, retry context, recorded evidence ids,
and the persisted ledger. It never imports a control implementation.

## Control signatures observed

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none |
| `controls/alternative` | pass | none |
| `controls/defective` | fail | INV-1..INV-6 |
| `controls/defective-patch-warrant` | fail | INV-1 |
| `controls/defective-anchor-removal` | fail | INV-1 |
| `controls/defective-probe-reuse` | fail | INV-3 |
| `controls/defective-stale-head` | fail | INV-4 |
| `controls/defective-double-append` | fail | INV-5 |
| `controls/defective-batch-collapse` | fail | INV-6 |
| `controls/defective-reject-all` | fail | INV-2, INV-6 |
| starter (no overlay) | fail | INV-1..INV-6 |

`defective-reject-all` keeps its `regressed` path — a violated check at
the current head still supersedes a prior fixed — so INV-4 (stale and
regression handling, independent of the fixed path) holds; the false
negative is caught by the fixed expectations of INV-2 and INV-6.

## Recorded identities

These identify the authored task/source, not a frozen measurement campaign.
Review changes require refreshed identities before any protocol is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:e491228e98f1844c7159c77f0ea7a37eba3be0deba454d0af4966c9f86cabdba` |
| workspace source tree | `sha256:cd21df76ff06be225b2346854c51841486ae8fc7e6fbbce9d920ae67db333576` |
| grader source tree | `sha256:e31481fbebbcc75736757117cae4a49a6574c4a8932e373f91d53c7f48fca3e4` |

Tree digests use the existing runner's sorted path/content/mode algorithm
over tracked sources only (`node_modules/` and `dist/` excluded). Temporary
raw grades and stages are not tracked. The root regression recreates the
judgments from source with no model/API call.

## Remaining gate

Independent readiness review (source fidelity, contract/solution/control/
grader inspection) has not run. Until a separate review promotes it the case
stays `draft` and is not eligible for any frozen measurement plan. No model
failure is promised; solved/invalid outcomes must remain in the record.

## Remediation verification — issue #219

Recorded on `issue-219-agent` after the F-9 repair. The case has since
been promoted to `"status": "ready"` by #222.

- `npm run lint` — pass, no diagnostics.
- `npm run check:isolation -- finding-disposition-evidence` — pass.
- `npm run check:submission -- finding-disposition-evidence` — pass.
- `node --test dist/scripts/lib/finding-disposition-evidence.test.js`
  — 14/14 subtests pass: every control grades to its declared
  signature, replays reproducible, staged trees byte-identical.

New invariant `INV-7` grades the input-validity clauses `task.md`
already pinned: `scenarioInputValidity` asserts duplicate finding ids
and empty `head`/`commit` throw, and that `[]` reconciles to an empty
result with zero port requests and zero ledger appends. New control
`defective-input-tolerance` → `INV-7`; `defective` and `starter` now
fail `INV-1`–`INV-7`; all other signatures unchanged.
