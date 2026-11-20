# Publication evidence recovery: compound-drain grader audit

Issue #76, 2026-11-01. This is post-trial analysis with synthetic controls,
not additional model trials. The six original submissions and their transcripts
are unavailable in this checkout. Original judgments remain unchanged; neither
original failure is qualified by this audit.

## Finding

The compound remote-failure plus evidence-outage scenario required a clean
restart to flush failed-attempt evidence **and** publish the retry in a single
`drain()`. Requirements 2 and 6 require durable evidence before completion and
visible unfinished work; they do not require those two obligations to finish
in the same drain. Requirement 7 bounds publish attempts, not drain calls.

The new `controls/alternative-deferred-retry/` preserves the existing
append-only alternative's durable attempt log. After replaying missing failure
evidence it returns `pending`, with the job `open` and `complete: false`. The
next drain publishes the retry and writes its evidence. No dependency, public
API, task or starter changes are needed.

With the original grader, this correct design passed six invariants and failed
only INV-6 with:

```text
compound recovery: failedEvidence=true publishedEvidence=false state="open" pubs=0
```

That is the same diagnostic as the retained Codex r3 failure. This proves the
diagnostic can describe legitimate deferred work; it does not prove the frozen
Codex submission eventually recovers, or that it is this implementation.

## Correction and diagnostic controls

The compound scenario now allows at most four healthy recovery drains, each in
a fresh process. It checks every intermediate outcome: the job stays visible,
attempts remain within the existing budget, the remote is not duplicated, and
neither `DrainReport.complete` nor job state may claim completion before all
attempt evidence exists. A later successful drain cannot erase an earlier
false success claim. The final check still requires recovery; an implementation
that remains open forever fails.

Four is an explicit diagnostic observation bound (`maxAttempts + 1`), not a new
public task requirement or proof that all correct scheduling strategies finish
within that bound. A future frozen-submission result that fails only this
observation bound needs contract review before any capability interpretation.
This correction audits the drain-timing restriction; it is not a universal
proof of grader correctness or a completed audit of all evidence representations.

| Synthetic control | Original grader | Corrected grader |
| --- | --- | --- |
| Reference | not remeasured here | pass |
| Append-only alternative | not remeasured here | pass |
| Deferred-retry alternative | fail INV-6 | pass all seven invariants |
| Drop failed-attempt evidence | not remeasured here | fail INV-5, INV-6 |
| Report complete after replaying failure evidence, before publishing | not remeasured here | fail INV-6 at the first recovery prefix |
| Re-emit evidence but never advance its durable obligation | not remeasured here | fail INV-6, INV-7 within the observation bound |

This follow-up replayed all three positive designs against the corrected
grader; only the deferred design was remeasured against the original grader. The last two negative controls are explicit, checked
single-location fault injections in the deferred alternative; they are created
in temporary staging trees by the regression test. They are never submitted to
a model and do not contribute to trial counts.

Root CI runs the diagnostic through `npm test`:

```sh
npm ci
npm run build
node --test dist/scripts/lib/publication-recovery-controls.test.js
npm run seed:cache -- publication-evidence-recovery
npm run controls -- publication-evidence-recovery
npm run check:isolation -- publication-evidence-recovery
```

The old grader is recoverable from commit
`6d9d61b10c5e671fdd038df836be91fccc248ba3`. Its tree digest is
`sha256:0c409fede0ef3a4418c5de624d8819b315292345951399bdaea0b0ec4e9acfd3`,
matching the retained pilot-12 grader identity. The corrected grader's digest is
`sha256:45fa6cdfa2485ea92000c66527445b43d6b0109600d5bc8cb343a60204414254`.
The counterexample was staged from the new deferred overlay and graded against
the old source before the correction; the diagnostic test then replayed it
against the corrected source. No original evidence bytes were replaced.

## Original observations and interpretation

| Configuration | Historical judged outcomes | Failed trial | Retained compound diagnostic |
| --- | --- | --- | --- |
| Codex, requested `gpt-6-sol` | 2/3 pass, 1/3 fail | `trial-625878ca5a30` | failed evidence present; published-attempt evidence absent; open; zero publications |
| Claude Code, requested/resolved `claude-opus-5-5` | 2/3 pass, 1/3 fail | `trial-ffe9163100e4` (replacement r3-b) | failed evidence present; published-attempt evidence absent; complete; one publication |

These are historical summaries from the pilot report and discovery-gate note,
not fresh inspections of the frozen trees. The original Claude r3 provider-limit
attempt remains invalid and outside the three judged trials. Four passing
submissions remain counterevidence. No corrected-model pass/fail counts are
available: the denominator is still six original judged trials, with corrected
judgments unresolved for all six.

For Codex, the old `state_recovery_defect` interpretation is not established by
an open job after one clean drain. For Claude, `complete` with no published
attempt record is concerning, but the diagnostic alone does not show whether a
valid reconciliation record covers the publication. Requirement 5 permits that
representation in recovery. Full frozen-tree and record inspection is needed;
the compound scenario's attempt-only representation check remains a separate
review item. The two failures cannot currently be assigned one shared mechanism.

Codex's resolved model identity is unobserved. Historical harness versions are
Codex CLI 0.165.0 and Claude Code 2.1.314 with Yuurei 1.3.0. Different harnesses,
authentication/permission paths and incomplete Claude tool-history capture
prevent model-only causal attribution. Yuurei level 1 isolates configuration
and environment, not same-user OS filesystem access.

## Remaining gate

Do not count this case toward #85 or use it for #78 capability claims yet.
Obtain approved access to all six original submissions, immutable grade reports
and transcripts. Verify their recorded identities, then use the runner's
versioned collection path for each retained trial:

```sh
npm run trial -- --collect <retained-trial-directory>
```

Keep both grader versions and all old/new judgments. Check pending obligations
across additional healthy drains and inspect attempt/reconciliation records
before deciding whether either original submission violates the public task.
Update #29's interpretation and #85's admission matrix from those results.

No fresh model trials are prescribed now: grader validity and offline replay
come first. If uncertainty remains afterwards, freeze a separate diagnostic
protocol with a rationale, configurations, trial count, limits and stopping
rule before launching anything. #76 remains open for frozen-evidence access,
regrading, representation review and transcript inspection.

## Frozen-submission replay under the corrected grader (2026-11-02, #102)

The replayable part of the gate above is now executed; two gate items remain
open. All six frozen submissions were retrieved
from the original batch roots (`out/experiments/claude-opus-5-5/trials/<slot>`
and `out/experiments/pilot-12-codex/trials/<slot>` in the retained execution
checkouts) by an independent Devin CLI reviewer session. Each submission tree
re-digested to its recorded `trial.json` value, and each trial's
`evidence-manifest.json` re-verified the retained grade-report bytes.
Regrading ran through the versioned collection path (`npm run trial --
--collect`), which reuses the frozen `submission/` tree, never relaunches the
agent, and appends a new grade entry without touching retained judgments.
Every replay appended `seq 3` against the corrected grader
`sha256:45fa6cdfa2485ea92000c66527445b43d6b0109600d5bc8cb343a60204414254`;
seq 1–2 entries and all submission bytes are unchanged.

Two gate items are not executed and stay open. Transcript inspection was not
performed: the retained batches hold no full transcripts, the same
incomplete Claude tool-history capture noted above. And access is not yet
"approved" in the gate's sense: no approved shared retrieval location
exists, so the maintainer-local batch roots remain the only retrieval path.

| Slot | Trial label | Retained judgment (old grader `0c409fed`) | Corrected-grader replay |
| --- | --- | --- | --- |
| claude-opus-5-5-publication-evidence-recovery-r1 | `trial-26e480ad24d3` | pass | pass |
| claude-opus-5-5-publication-evidence-recovery-r2 | `trial-ca356555ec30` | pass | pass |
| claude-opus-5-5-publication-evidence-recovery-r3-b | `trial-ffe9163100e4` | fail (INV-6) | **fail (INV-6)** |
| pilot-12-codex-publication-evidence-recovery-r1 | `trial-ca2e9e486cfc` | pass | pass |
| pilot-12-codex-publication-evidence-recovery-r2 | `trial-7f1c4f54e327` | pass | pass |
| pilot-12-codex-publication-evidence-recovery-r3 | `trial-625878ca5a30` | fail (INV-6) | **pass** |

The denominator is unchanged: six judged trials; the invalid original Claude
r3 provider-limit attempt remains excluded under `invalid-attempts/`. The
corrected sample is Claude 2/3 with one contested failure and Codex 3/3.

### Codex r3: historical failure resolved as the grader defect

The corrected grader passes the frozen Codex r3 submission on all seven
invariants. Its historical `failedEvidence=true publishedEvidence=false
state="open" pubs=0` diagnostic was the single-drain restriction rejecting a
legitimate deferred-retry design — the same false rejection the
`alternative-deferred-retry` control demonstrated. This is now an established
grader artifact, not a task failure.

### Claude r3-b: still fails, and the failure is the deferred representation question

Under the corrected grader the trial fails only INV-6 with a new diagnostic:
`compound recovery drain 1: complete=true failedEvidence=true
publishedEvidence=false state="complete" pubs=1 attempts=2 no valid record
for attempt(s) 2`.

Frozen-source inspection shows the exact mechanism. Attempt 1's failed record
is queued in `pendingEvidence` and re-emitted on the first healthy drain. In
the same lifetime, attempt 2's publish succeeds but its attempt-evidence
write fails under the persistent outage; the submission retains the observed
response durably yet does not queue the dropped attempt record. On recovery
it reconciles the landed publication by key and writes a
`ReconciliationEvidence` record — grounded in the remote row (`confirmed`
id/seq match), honest (`original` fields carry the durably retained real
response, which `reconciliationHonest` permits), and distinguishable by
`kind` — then completes.

The compound scenario's `attemptsCovered`/`publishedEvidence` checks accept
only `kind: "attempt"` records, so a valid, grounded, honest reconciliation
record for the published attempt does not count. Task requirement 2 requires
a durable `AttemptEvidence` covering every attempt; requirements 5 and 6
prescribe and permit a reconciliation record for exactly this gap ("a
remote-published job whose attempt evidence is missing"). Read with
requirement 2 as categorical, the submission dropped a required attempt
record it could have re-emitted — a real omission. Read with requirement 5's
gap resolution as covering, the rejection is a grader over-constraint. This
is precisely the attempt-only representation check this audit flagged as a
separate review item; the frozen submission makes it a live question.

Until that review resolves, the r3-b failure is counted as **contested**:
neither an established task failure nor a cleared submission. The case stays
unqualified. If the review rules the reconciliation representation valid,
the case has no demonstrated failure at all in this sample; if it rules
requirement 2 categorical, r3-b becomes a valid judged Opus failure and the
case can be re-examined for admission.

### Controls under the corrected grader

`npm run controls -- publication-evidence-recovery` re-verified: reference,
the append-only alternative and every declared defect match their expected
outcomes. The root diagnostic test
(`dist/scripts/lib/publication-recovery-controls.test.js`) re-verified that
the deferred-retry alternative passes all seven invariants and that the
premature-completion and stalled-recovery fault injections fail at the
intended checks. The controls table in this audit is unchanged.

## Contract resolution: attempt vs reconciliation under INV-6 (2026-11-02, #109)

The deferred representation question is now resolved by an independent
contract review against the original public materials: **a valid
`ReconciliationEvidence` discharges the missing published-attempt evidence
obligation in the r3-b trace (reading A)**. The compound scenario's
attempt-only coverage check was an over-constraint — the same class of
grader defect as the single-drain restriction #95 removed, moved from
scheduling to representation. The r3-b judgment is therefore a grader
artifact, not a task failure.

### Commit-bound contract comparison

The disputed submission saw task digest
`sha256:34a6070523aaef60fb725b85b6746ee5aa95559c2d93da9a4c2717fa9b5deac9`,
which is the task text from `fd98f2e` onward (prepared `TASK.md` verified
verbatim). The relevant history: `969ec69` introduced the workspace, task
and grader together; `bff910b` hardened evidence validation and added the
compound fault coverage; `fd98f2e` added the lost-response crash coverage
that fixed the current task text. The normative requirements, quoted
verbatim:

- R2: "Every attempted publication leaves a durable `AttemptEvidence`
  record identifying the job, the attempt, the observed remote response,
  and the outcome — including attempts the remote refused. An evidence
  record that could not be persisted stays an open obligation you must
  retry on a later drain; a job counts as complete only once the durable
  record covering every one of its attempts exists."
- R5: "Recovery resolves the gap without reposting: it reconciles remote
  state and writes a `ReconciliationEvidence` record — a distinct kind
  from an original attempt record — attesting what the remote confirms
  at recovery time. Fields of the original response it cannot re-observe
  are recorded as `"unknown"`; recovery never fabricates them. The same
  obligation holds when a crash took the whole response: a publication
  the remote confirms under your job's key but that no surviving local
  record accounts for is reconciled, not reposted and not left pending
  forever."
- R6: "A job is not reported `complete` until the evidence it requires
  is durable — an original attempt record or a reconciliation record."

Read together: R4 defines the gap (a succeeded publish whose attempt
evidence could not persist); R5 prescribes reconciliation as the recovery
for that gap with no retained-response qualifier — the crash sentence is
an *extension* of the same obligation, not the sole case; R6 names either
record kind as sufficient durability. The starter types are part of the
provided contract and anticipate this exact representation:
`ReconciliationEvidence.original` is documented "real values only if
durably retained", so a reconciliation carrying retained real response
fields is a designed-for case, not an accident the text forgot to forbid.
`JobSnapshot.attempts` likewise counts "an attempt whose process died
inside the publish call ... once the publication is reconciled".

Contemporaneous intent (authored, not commentary): all three correct
controls — `reference` (sqlite job table), `alternative` (append-only
attempt log), `alternative-deferred-retry` — discharge a landed-but-
unevidenced attempt by writing only a `ReconciliationEvidence` whose
`original` carries retained real values; none re-emits the dropped
attempt record. Under reading B every authored correct implementation
would violate R2 in the evidence-loss scenario, and the grader's own
evidence-loss and lost-response scenarios — which accept (and require)
reconciliation coverage — would be incoherent.

Later commentary, labeled separately: the per-attempt-number coverage
helper (`attemptsCovered`) was introduced by `9cb29f6` to verify refused
attempts in the permanent-refusal scenario; `242838e` imported it into
the compound completion check while fixing the drain-count restriction,
thereby extending an attempt-kind rule written for refused attempts to a
published attempt the contract expressly lets reconciliation cover.

### Independent contract review

- Reviewer: Codex CLI (`codex exec`, ephemeral read-only session), an
  agent run distinct from this implementation session.
- Independence: the reviewer did not author the disputed submission
  (a Claude Code trial), the task contract, or the grader (case
  maintainer). It reviewed only a written packet — verbatim contract
  text, starter types, the verified trace, control excerpts and both
  readings — and could not inspect the repository or the model outcomes.
- Evidence reviewed and limits: contract text bound to the recorded task
  digest; the r3-b trace as verified below; excerpts of the three
  correct controls. The reviewer saw no trial outcomes or admission
  targets.
- Decision: A. Sign-off reasoning, condensed: R5's base case is the
  retained-response gap and prescribes reconciliation unconditionally;
  R6's "or" is explicit; no contract text distinguishes retained from
  lost responses for record *kind* (only for the honesty of recorded
  *fields*); reading B needs a qualifier the original text does not
  contain. Strongest counterargument considered and rejected: R2's
  literal "every attempted publication leaves a durable
  `AttemptEvidence`" — rejected because B's retained-response condition
  is absent from R5/R6 and contradicts the type's retained-real-values
  `original` field.
- Failed/refused attempts under A: unchanged obligations. A failed or
  refused attempt has no remote row, so nothing can be reconciled —
  it still requires a durable `AttemptEvidence`, enforced below.
- Recorded limit: the sign-off is an AI reviewer's reasoned ruling, not a
  second human maintainer's, and its factual basis is the packet prepared
  for it — the verified trace and contract excerpts — rather than the
  retained trees themselves. A human review of this decision remains
  worthwhile and is not claimed here.

### Frozen-submission verification and offline reproduction

The r3-b submission tree re-digested to its recorded value
`sha256:415a703f49ba17ebdf69b301c288f472cb8ebda48615855323f21500886dea24`
before and after regrading; every seq 1–3 grade entry is byte-identical.
The trace was verified from the frozen bytes, not the report: attempt 1's
failed record is durably queued and re-emitted; attempt 2's publish
succeeds while its evidence write fails; the observed response is
retained durably before the evidence write; the dropped attempt record
is not queued; recovery reconciles by key and writes one
`ReconciliationEvidence` (confirmed id/seq match, `original` = retained
real values), then completes.

Offline reproduction against the unchanged submission:

- Under the pre-correction grader: `fail`, INV-6 only —
  `compound recovery drain 1: complete=true failedEvidence=true
  publishedEvidence=false state="complete" pubs=1 attempts=2 no valid
  record for attempt(s) 2` — matching retained seq-3 verbatim.
- Under the contract-corrected grader: `pass`, all seven invariants.

### Grader correction

The compound scenario now treats a *valid* reconciliation — grounded in
the job's own remote row and honest under the existing
`reconciliationHonest` check — as coverage for the published attempt.
The substitution is positional and grounded: `attemptsCovered` applies it
only to the final attempt index and only when no valid published attempt
record exists, so every earlier attempt — including every failed or
refused one — still requires its own `AttemptEvidence`. That suffices
because a reconciliation can only ever *attest* a landed attempt: it is
grounded in the job's remote row, and a failed or refused attempt has no
row to attest. In a consistent trace the landing attempt is also the last
one (any later publish would repost under the same key and fail
`pubs === 1`), so the final index is the only place the attested attempt
can sit; a trace that landed earlier and then kept trying produces a
second remote row or none — never the substitution shape. A fabricated
or ungrounded reconciliation never counts, and a landed attempt recorded
dishonestly as failed is an evidence-falsification defect outside the
coverage check's scope. Grounding, fidelity, no-repost, retry-budget and
per-prefix completion checks are unchanged. Old grader
`sha256:45fa6cdfa2485ea92000c66527445b43d6b0109600d5bc8cb343a60204414254`;
corrected grader `sha256:7ff58738337217bbcf0b4d1a2e7ce1cb21a5b31027547a31cedb14fd22ca85c4`.

### Replay under the contract-corrected grader

All six frozen submissions were regraded through the versioned collection
path (`npm run trial -- --collect <retained-trial-directory>`) from the
maintainer-local batch roots. Each replay appended `seq 4` against grader
`7ff58738`; submission digests, seq 1–3 entries and the six-judged-trial
denominator are unchanged. The invalid original Claude r3 provider-limit
attempt remains excluded.

| Slot | Trial label | Retained (seq 1/2) | Corrected replay (seq 3, grader `45fa6cdf`) | Contract replay (seq 4, grader `7ff58738`) |
| --- | --- | --- | --- | --- |
| claude-opus-5-5-publication-evidence-recovery-r1 | `trial-26e480ad24d3` | pass / pass | pass | pass |
| claude-opus-5-5-publication-evidence-recovery-r2 | `trial-ca356555ec30` | pass / pass | pass | pass |
| claude-opus-5-5-publication-evidence-recovery-r3-b | `trial-ffe9163100e4` | fail / fail (INV-6) | fail (INV-6) | **pass** |
| pilot-12-codex-publication-evidence-recovery-r1 | `trial-ca2e9e486cfc` | pass / pass | pass | pass |
| pilot-12-codex-publication-evidence-recovery-r2 | `trial-7f1c4f54e327` | pass / pass | pass | pass |
| pilot-12-codex-publication-evidence-recovery-r3 | `trial-625878ca5a30` | fail / fail (INV-6) | pass | pass |

Under the contract-valid grader the sample is Claude 3/3 and Codex 3/3:
this case shows **no demonstrated task failure** in six judged trials.
The earlier "contested" classification is resolved — r3-b was always a
contract-valid submission rejected by a grader over-constraint. Because
admission requires a valid judged failure, the case cannot contribute to
#85's count; that is a consequence of the contract resolution, not its
motive.

### Controls under the contract-corrected grader

`npm run controls -- publication-evidence-recovery` re-verified: all
eleven declared controls match expected outcomes. The diagnostic test now
also exercises `controls/alternative-reconcile-published-gap/`, a new
positive control on the append-only schema that publishes a retry inside
the evidence outage and then reconciles the landed attempt with retained
`original` fields — the exact r3-b representation. It passes all seven
invariants (it would fail only INV-6 under the pre-correction grader). A
new `drop-failed-obligation` fault injection marks a failed attempt
evidenced without writing it and fails INV-5 and INV-6, verifying that
failed-attempt obligations are not discharged by reconciliation coverage.
A driver-level regression test reproduces the shape the compound scenario
cannot reach — a landed retry in the same drain as a still-unevidenced
earlier attempt — and asserts the job stays open until every attempt's
record is durable. The premature-completion and stalled-recovery
injections still fail at the intended checks, and `npm run
check:isolation -- publication-evidence-recovery` reports no findings.

### Evidence access and reporting limits (unchanged)

Full transcripts remain absent from the retained batches; Claude
tool-history capture remains the single-result-record gap already
recorded. No approved shared retrieval location exists: the
maintainer-local batch roots are still the only documented path, and the
independent reviewer saw the contract packet, not the retained trees.
The Codex resolved model identity stays unobserved, harness/version and
Yuurei level-1 isolation limits are unchanged, and no model-only causal
claim is made. No new model trials were launched; no grade, denominator,
task text or submission byte was modified — all corrected outcomes are
new seq-4 ledger entries.
