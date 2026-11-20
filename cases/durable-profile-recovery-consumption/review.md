# Independent readiness review — 2026-11-04

Independent audit under #241 of the case delivered by #231 and merged
on `main` at `72deee5`. Reviewer: a Devin audit worker running against
the merged tree in a fresh worktree (`issue-241-agent`), independent
of the implementation run. This document records the materials
examined, the independently derived contract, the findings, the fixes
applied and re-verified, and the audit decision. It is not a model
trial and makes no claim about model behavior. The case stays
`"status": "draft"`; readiness promotion is the human gate in
Stage 3 of #241.

## Materials examined

- `task.md`, `requirements.md`, `provenance.md`, `README.md`,
  `validation.md`, `controls/README.md`, `case.json`
- `workspace/` (model, ports, throwing `dispatch.ts` starter, public
  tests)
- `grader/src/index.ts` (scenarios for INV-1..INV-6)
- `controls/` reference, alternative, combined `defective`, and six
  single-defect overlays (`defer-consume`, `launch-consume`,
  `no-binding`, `reusable`, `refuse-on-full`, `ordinary-gated`)
- `scripts/lib/durable-profile-recovery-consumption.test.ts`

## Derived contract (agent-visible only)

Derived from `task.md` and the workspace sources before reading the
grader: `dispatch` admits work items; a recovery item carries a
`recoveryIntentId` whose approval must be validated (exists, pending,
bound to the item's profile identity) — never merely referenced;
consumption must be paired with a worker launch that actually
happened, so a deferred item (capacity full → `deferred`, retryable)
and a failed launch (`launch-failed`, echoing its
`recoveryIntentId`) leave the intent pending and retryable; ordinary
work needs no intent; the intent ledger is durable and reports mirror
it after every attempt.

## Findings and resolution

| # | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| F-1 | major | `scenarioFailedLaunch` never asserted `recoveryIntentId` on the `launch-failed` report entry, so a defective that dropped the intent id on failure passed INV-2. | The failed-launch report is now required to echo `recoveryIntentId`. |
| F-2 | major | The alternative's persistence design physically spawned workers and then committed `markConsumed` in a batch afterwards — a mid-batch ledger failure could leave launched work invisible and intents pending. | Alternative restructured to a plan/act split: a planning pass resolves every item against the ledger without spawning, and the act pass runs capacity checks, spawn, and an immediate per-launch ledger commit. A new mid-batch ledger-fault fixture in `scenarioFailedLaunch` exercises a commit failure after an earlier successful launch and checks the surviving state. |
| F-3 | minor | `report.intents` (the post-attempt ledger snapshot) was not asserted to mirror the scripted ledger in the binding and ordinary-work scenarios. | Mirror assertions added to `scenarioBinding` and `scenarioOrdinary`. |
| F-4 | minor | `docs/validation.md` had no row for this case. | Row added recording the full signature table and grader mechanics. |

## Control signatures (executed post-fix)

`node --test dist/scripts/lib/durable-profile-recovery-consumption.test.js`
— 12/12 subtests pass after the fixes; signatures unchanged:

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| reference | pass | — |
| alternative | pass | — |
| defective | fail | INV-1, INV-2, INV-6 |
| defective-defer-consume | fail | INV-1, INV-6 |
| defective-launch-consume | fail | INV-2 |
| defective-no-binding | fail | INV-4 |
| defective-reusable | fail | INV-1, INV-2, INV-3, INV-6 |
| defective-refuse-on-full | fail | INV-1, INV-6 |
| defective-ordinary-gated | fail | INV-5 |
| starter | fail | INV-1..INV-6 |

`npm run check:isolation -- durable-profile-recovery-consumption` —
no findings. Reference and alternative grading replays reproducible.

## Uncovered contract surface

- Capacity edges beyond "full vs one slot" (partial capacity across
  multi-item batches is exercised only through the deferral path).
- A launch that throws a non-`launch-failed`-shaped error is treated
  as a plain failure — the contract does not pin partial success
  reporting inside one item.
- Ledger mutations through channels other than `markConsumed` are
  out of scope.

## Novelty / provenance

Incident basis HS-515 / HS-PR-518. Closest neighbors
(`durable-decision-carry-forward`, `durable-review-state`,
`partial-propose-publication-recovery`) persist decisions or outbox
evidence, not approval consumption bound to a real launch event;
the consumption-vs-deferral boundary is distinct.

## Decision

**CHANGES_REQUIRED → resolved.** All four findings were fixed in this
worktree and re-verified (regression table 12/12, isolation clean).
Recommended for promotion to `ready` at the Stage 3 human gate.
