# Independent readiness review — 2026-11-03

Review under #163 of the implementation delivered by #149 and merged in
PR #158. Reviewer: Devin agent run for #163 in a fresh session and
worktree, independent of the implementation run (per the operator's
ruling that a separate session satisfies independence). This document
records the materials examined, the findings, the source-access depth
and the readiness decision. It is not a model trial and makes no claim
about model behavior.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (five scenario families across
  process-lifetime spawns; remote surface, op log, publish record and
  attempt-history assertions), `grader/src/driver.ts`
- `workspace/` (throwing `createProposer`, types, `RemoteHost` with
  scripted `dropCreateAcks` faults and a durable op log, `RunLedger`,
  component tests)
- `controls/reference`, `controls/alternative`, `controls/defective`
  and all seven single-defect overlays
- `scripts/lib/partial-propose-publication-recovery.test.ts`
- Sources: private issue `CW-307` — the issue body (no comments) was
  read directly at authoring time per `provenance.md`; linked PR diffs
  were not fetched (disclosed). This pass relied on the recorded
  provenance plus re-verification that the retained mechanism maps to
  the public contract.

## Findings

Contract sufficiency. `task.md` pins the full converge contract: the
exact identity tuple (branch + commit + `run:<id> patch:<id>` marker),
verify-then-return for published records, adopt/refuse rules for
pre-existing PRs including the closed/merged exclusion, the
never-force-push branch rule, the lost-acknowledgement `unknown` state
and later reconciliation, typed refusal reasons named literally
(`unknown-run`, `remote-branch-diverged`, `foreign-pull-request`,
`published-record-diverged`), no-mutation-on-refusal, append-only
attempt history, and idempotent replay. Every graded rule is public.

Requirement map. `requirements.md` maps each scenario to numbered
clauses and literal assertions; seeded stores are fixture data. The
grader inspects only durable surfaces — `remote/state.json` (branches,
PRs, applied ops), `runs/state.json` (publish record, history) — and
compares the full remote surface before/after every refusal, so writes
outside the op-log affordances are caught.

Grader fairness. Both directions are covered: mutating-where-forbidden
(`force-push`, `ignore-sha`, `ignore-marker`, `fixture-overwrite`,
`overwrite-record`) and under-recording (`silent-drop`,
`duplicate-pr`). The lost-ack path is deterministic via scripted
`dropCreateAcks`. The alternative (pure `assess` plan then single
effect step, durable workDir intent log) passes — no reconcile order
or structure is required.

Controls. Executed in this pass: reference and alternative pass all
seven invariants; `defective` fails its declared set; each of the
seven single-defect overlays fails its declared targets; the starter
fails all seven by judged behavior; a clean reference replay is
reproducible; grading leaves the submitted tree byte-identical.

Reproduction. Executed 2026-11-03 on `issue-163-agent` (Node 24) at
base commit `d191db1`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/partial-propose-publication-recovery.test.js` | 11/11 subtests pass |
| `npm run check:isolation -- partial-propose-publication-recovery` | no findings |
| Contract-vs-scenario audit | all five scenario families trace to published `task.md` clauses |
| Recorded identities re-verified | task.md, workspace and grader digests match `validation.md` |

Source fidelity. `CW-307`'s retained mechanism — push landed, create
failed/lost-ack, blind re-run cannot resume, record overwritten by a
refusal — maps to the contract's reconcile-then-act identity rules.
Eval-synthetic simplifications (identity tuple, marker format,
disposition/reason vocabulary, in-process fakes, added idempotence)
are honestly disclosed and pinned openly in `task.md`.

Distinctness. `publication-evidence-recovery` covers durable local
evidence across the publish/settle boundary; `publication-admission-
authority` covers write legitimacy. This case is about safe remote
convergence after partial publication — identity-checked adoption,
never-overwrite — a distinct axis. `partial` is the only case driving
scripted remote faults.

## Limitations

- Whether upstream verifies marker/identity or only head/base is
  unspecified; the case pins exact identity openly (disclosed).
- The `adopted`/`published` distinction is eval-synthetic
  (disclosed; required for the lost-ack path to be observable).

## Decision

**Ready.** No grader defect or isolation violation was found, and
`case.json` is promoted to `status: "ready"` in this pass. Amendment
recorded after the frontier-24 batch: clause 7's "the same
disposition" did not name its referent, and five of six submissions
read it as replay-the-original (`adopted`); clause 1 and clause 7 now
pin the publish-record disposition explicitly, so the promotion
stands on the clarified contract. No model result or admission
implication follows — eligibility stays with #84/#85.
