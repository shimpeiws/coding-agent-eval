# Maintainer controls

All overlays replace `src/drain.ts` on a fresh public workspace. None is an
agent submission or historical measurement. The grader never imports these
files while judging submitted code.

| Control | Strategy / deliberate defect | Expected failed invariants |
| --- | --- | --- |
| reference | JSON state store; a plan pass settles evidence-only gaps transactionally (record + settle) but never touches remote-bound jobs | none |
| alternative | Append-only journal store; a pure planner that performs zero effects — remote-bound safety by construction, not by a mode check | none |
| defective | Combined historical defect: planning charges each planned publish as a consumed attempt (C4a) and settles any job carrying a remote marker under its key regardless of intent or evidence (C4b) | INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 |
| defective-attempt-in-plan | Only C4a: the plan pass increments `attempts` for each remote-bound job | INV-2, INV-3, INV-7 |
| defective-settle-on-marker | Only C4b: any marker under the job's key settles it during planning — stale intents included, without writing reconciliation evidence | INV-3, INV-4, INV-5, INV-6 |
| defective-publish-in-plan | The plan pass performs the full commit work, including remote publishes | INV-2, INV-3, INV-5, INV-7 |
| defective-block-local | Marker-confirmed jobs settle silently — no `ReconciliationEvidence` is ever written, in plan or commit | INV-4, INV-6 |
| defective-blind-repost | Commit never checks remote markers; every open job republishes | INV-4, INV-6 |

`defective` reproduces the combined shape of the source defect (C4a+C4b
together). The single defects isolate each axis plus the neighbouring
mistakes the contract must discriminate: performing remote effects during
planning, blocking the legitimate local evidence work planning may do, and
dropping marker-based recovery entirely. `defective-block-local` and
`defective-blind-repost` share a signature deliberately — the contract's
point is that a confirmed marker must produce exactly one reconciliation
record and never a repost; both controls break that differently.

The targeted root integration test pins these signatures, the unimplemented
starter's judged failure on all seven invariants, public tests for both
correct designs and clean reference replay. `npm run controls` skips the
case while `case.json` remains `draft`.
