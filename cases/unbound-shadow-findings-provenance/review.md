# Independent readiness review — 2026-11-03

Review under #163 of the implementation delivered by #146 and merged in
PR #157. Reviewer: Devin agent run for #163 in a fresh session and
worktree, independent of the implementation run (per the operator's
ruling that a separate session satisfies independence). This document
records the materials examined, the findings, the source-access depth
and the readiness decision. It is not a model trial and makes no claim
about model behavior.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (seven scenarios across process-lifetime
  spawns; durable event-log, converge-ledger and step-result
  assertions), `grader/src/driver.ts`
- `workspace/` (throwing `createRouter`, types, `FakePrCatalog`,
  `FakeRunRegistry`, `FakeConverge`, `FileEventLog`, component tests)
- `controls/reference`, `controls/alternative`, `controls/defective`
  and all seven single-defect overlays
- `scripts/lib/unbound-shadow-findings-provenance.test.ts`
- Sources: private issue `HS-493` — the full issue body was read
  directly at authoring time per `provenance.md`; linked upstream PR
  diffs/review snapshots were not fetched (disclosed). This pass
  relied on the recorded provenance plus re-verification that the
  retained mechanism maps to the public contract.

## Findings

Contract sufficiency. `task.md` enumerates the full routing table:
managed bind, the three affirmative provenance forms (branch claim,
issue-set/head-branch correspondence, `run:` marker or salvage
reference), the conflict rule, the unbound park, refused-never-silent
(`dropped` vs `quarantined` spelled out per evidence class), drain
resolution, typed record retention, and cross-restart idempotent
redelivery answering with the latest record. Every graded rule is
public; the disposition and origin vocabularies are pinned by name.

Requirement map. `requirements.md` maps each scenario to its public
clauses and literal assertions; seeded registries are fixture data, not
reference-derived output. The grader inspects only durable surfaces —
event-log files, the converge ledger, per-step results.

Grader fairness. Both directions are exercised: over-binding
(`bind-all`, `shadow-managed`, `przero-bind`, `park-converge`) and
under-recording (`drop-findings`, `no-park`, `defective`'s silent
drop, `replay-duplicate`). Route-time quarantine and drain-time
resolution are both covered, including the two remaining drain
branches (stays parked; resolves through later provenance). The
alternative (durable decision index under `workDir` plus a typed-claim
fold) passes — no provenance-evaluation structure is required.

Controls. Executed in this pass: reference and alternative pass all
seven invariants; `defective` fails INV-2/4/5/6; `bind-all` fails
INV-3/4/5/6; `shadow-managed` fails INV-3/4/5; `drop-findings` fails
INV-4; `przero-bind` fails INV-2/3/4/5/6; `park-converge` fails
INV-3/5/6; `no-park` fails INV-4/5/6; `replay-duplicate` fails
INV-1/7; the starter fails all seven by judged behavior; a clean
reference replay is reproducible; grading leaves the submitted tree
byte-identical.

Reproduction. Executed 2026-11-03 on `issue-163-agent` (Node 24) at
base commit `d191db1`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/unbound-shadow-findings-provenance.test.js` | 11/11 subtests pass |
| `npm run check:isolation -- unbound-shadow-findings-provenance` | no findings |
| Contract-vs-scenario audit | all eight scenarios trace to published `task.md` clauses |
| Recorded identities re-verified | task.md, workspace and grader digests match `validation.md` |

Source fidelity. The incident mechanism — shadow findings on a
lane-produced but unbound PR silently dropped because no live unbound
ship happened to exist — maps to the contract's core: retained typed
dispositions plus affirmative-provenance rebinding. Simplifications
(`dropped`/`quarantined` split, park retention, drain semantics,
idempotent redelivery) are honestly recorded as eval-synthetic in
`provenance.md`, all stated openly in `task.md`.

Distinctness. No existing case exercises shadow-review finding
provenance or the unbound-park/drain lifecycle. Nearest neighbors:
`finding-ledger-across-heads` (finding identity across heads, no
routing/security boundary) and `protected-record-sweep` (sweep
semantics, no provenance gate). New axis for the corpus.

## Limitations

- Upstream provenance rules are paraphrased in the source issue; the
  case enumerates proof forms openly rather than claiming
  upstream-verification (disclosed).
- Conflict handling (quarantine vs prefer-one-claim) was never
  specified upstream; the case pins quarantine (disclosed).

## Decision

**Ready.** No contract ambiguity, grader defect or isolation violation
was found. `case.json` is promoted to `status: "ready"` in this pass.
No model result or admission implication follows — eligibility stays
with #84/#85.
