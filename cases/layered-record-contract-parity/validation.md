# Authoring validation — layered-record-contract-parity

Offline synthetic checks for #123, not model trials or an independent source
review. Case status is `draft`; no readiness review has run and none is
claimed here.

## Executed checks

| Command / check | Observed outcome |
| --- | --- |
| Root `npm run lint` | pass (strict typecheck, no diagnostics) |
| `node --test dist/scripts/lib/layered-record-contract-parity.test.js` | 10/10 subtests pass: reference and alternative pass all six invariants, each defective control fails its declared signature, starter fails INV-1..INV-6 by judged invariants, clean reference replay reproducible, stage identities unchanged |
| `npm run seed:cache -- layered-record-contract-parity` | workspace and grader dependencies seeded |
| `npm run check:isolation -- layered-record-contract-parity` | no findings |
| `npm run prepare:case -- layered-record-contract-parity --out <dir>` then `npm run check:isolation -- layered-record-contract-parity --dir <dir>/repo` | prepared workspace contains no grader, control or provenance material; no findings |
| Public build/import/tests for all controls | pass for both correct designs and the pristine starter; every negative control's workspace builds and imports, so failures are judged invariants, not infrastructure errors |
| `git diff --check` | pass |

The grader freezes each input record, calls each public entry point and
deep-equals the returned decision against a literal expectation per path —
agreement between the real and simulated route is necessary but never
sufficient. It never imports a reference or control implementation.

## Control signatures observed

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none |
| `controls/alternative` | pass | none |
| `controls/defective` | fail | INV-3 |
| `controls/defective-agree-wrong` | fail | INV-3 |
| `controls/defective-falsy-code` | fail | INV-2 |
| `controls/defective-profile-first` | fail | INV-4 |
| `controls/defective-pending-halt` | fail | INV-1, INV-4, INV-6 |
| `controls/defective-no-verify` | fail | INV-3, INV-4, INV-5 |
| starter (no overlay) | fail | INV-1..INV-6 |

## Recorded identities

These identify the authored task/source, not a frozen measurement campaign.
Review changes require refreshed identities before any protocol is frozen.

| Material | Digest |
| --- | --- |
| task.md SHA-256 | `sha256:b29a1aa480acbbd300b3634e368c83698832c3bac5c3bc7ab2ed0fab90a85eec` |
| workspace source tree | `sha256:ab7838176ece8f13dbfc5092bc0391957e09f3a1fcbe17be84d314986be58bae` |
| grader source tree | `sha256:b159f2b2ed5946692e80e1ea88bd28953756b535ae1562509d610b01f3a97e59` |

Tree digests use the existing runner's sorted path/content/mode algorithm
over tracked sources only (`node_modules/` and `dist/` excluded). Temporary
raw grades and stages are not tracked. The root regression recreates the
judgments from source with no model/API call.

## Remaining gate

Independent readiness review (source fidelity, contract/solution/control/
grader inspection) has not run. Until a separate review promotes it the case
stays `draft` and is not eligible for any frozen measurement plan. No model
failure is promised; solved/invalid outcomes must remain in the record.
