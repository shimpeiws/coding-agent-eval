# Independent readiness review — 2026-11-03

Review under #163 of the implementation delivered by #150 and merged in
PR #161. Reviewer: Devin agent run for #163 in a fresh session and
worktree, independent of the implementation run (per the operator's
ruling that a separate session satisfies independence). This document
records the materials examined, the findings, the source-access depth
and the readiness decision. It is not a model trial and makes no claim
about model behavior.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `grader/src/index.ts` (five scenarios across process-lifetime
  spawns; store `state.json` surfaces and per-step results),
  `grader/src/driver.ts`
- `workspace/` (throwing `createSweeper`, types, `CardLedger`,
  `RunLedger` with `admit` capacity, `ResumeEventLog`, component
  tests)
- `controls/reference`, `controls/alternative`, `controls/defective`
  and all seven single-defect overlays
- `scripts/lib/terminal-card-live-run-reconciliation.test.ts`
- Sources: private issue `HS-500` — the issue body was read directly
  at authoring time per `provenance.md`; linked PR diffs were not
  fetched (disclosed). This pass relied on the recorded provenance
  plus re-verification that the retained mechanism maps to the public
  contract.

## Findings

Contract sufficiency. `task.md` pins the complete sweep contract:
card-terminal precedence over budget expiry with literal reasons and
`settledAt`, scope limited to `pending_retry` (running/settled and
within-budget records untouched), evidence preservation (attempt
history, enumerable records), capacity release observable through
`admit`, per-event resolution through named tasks only with unbound
TTL expiry, deterministic sorted report lists, and restart-safe
idempotence. Every graded rule is public; status, reason and origin
vocabularies are named in the task.

Requirement map. `requirements.md` maps REQ-1..7 to INV-1..7 with
literal scenario descriptions; seeded stores are fixture data. The
grader inspects only durable surfaces and compares whole `state.json`
payloads — including byte-identical idempotence and untouched-record
checks — not just report lists.

Grader fairness. Both directions are covered: under-settling
(`live-forever`, `ignore-budget`, `defective`) and over-reaching
(`misbind`, `retry-resurrect`, `eager-settle`), plus evidence
destruction (`wipe-history`, `double-settle`). The card-terminal
precedence, unknown-task and bound-origin-TTL edge cases are all
driven literally. The alternative (immutable snapshot → pure plan →
single apply with a durable watermark) passes — no sweep structure is
required.

Controls. Executed in this pass: reference and alternative pass all
seven invariants; `defective` fails INV-1..4; `live-forever` fails
INV-1/2/4; `wipe-history` fails INV-7; `misbind` fails INV-4/5;
`retry-resurrect` fails INV-1..6; `double-settle` fails INV-3/6/7;
`ignore-budget` fails INV-3; `eager-settle` fails INV-1/3/4/5; the
starter fails all seven by judged behavior; a clean reference replay
is reproducible; grading leaves the submitted tree byte-identical.

Reproduction. Executed 2026-11-03 on `issue-163-agent` (Node 24) at
base commit `d191db1`:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/terminal-card-live-run-reconciliation.test.js` | 11/11 subtests pass |
| `npm run check:isolation -- terminal-card-live-run-reconciliation` | no findings |
| Contract-vs-scenario audit | all five scenarios trace to published `task.md` clauses |
| Recorded identities re-verified | task.md, workspace and grader digests match `validation.md` |

Source fidelity. `HS-500`'s retained mechanism — archived card,
orphaned `pending_retry` leaking a live slot past budget, unbound
event waiting forever — maps directly to the three-store
reconciliation contract. The all-named-tasks-settled resolution rule
is the conservative reading of the unspecified upstream behavior and
is stated openly (disclosed). Eval-synthetic status/reason names and
added idempotence are pinned in `task.md`.

Distinctness. `protected-record-sweep` exercises the opposite
boundary — a sweep that must NOT transition protected/terminal
records, with no capacity model or event log. This case requires
transitions across three stores plus capacity accounting — an
explicit non-overlap already recorded in `provenance.md`.
`admission-capacity-lifecycle` is borrow lifecycle, not orphan
reconciliation. New axis.

## Limitations

- Whether upstream settles orphaned retries explicitly or via TTL
  machinery is unspecified; the case pins the explicit reasons openly
  (disclosed).
- Whether upstream resolves events via run records or a binding table
  is unknown; the case uses terminal run status (disclosed).

## Decision

**Ready.** No contract ambiguity, grader defect or isolation violation
was found. `case.json` is promoted to `status: "ready"` in this pass.
No model result or admission implication follows — eligibility stays
with #84/#85.
