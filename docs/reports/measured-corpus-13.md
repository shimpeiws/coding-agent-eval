# What 13 measured cases support, and what to investigate next

Research snapshot for pre-publication issue `#118`, based on main `4ef2fc33206656b110080a1a9f0c85f5a9184c67`, with explicitly identified later evidence. The deliverable is a comparative design decision, not a case implementation or new admission review.

## Decision and evidence boundary

The corpus contains 13 measured cases, 78 judged submissions and two provider-limit invalid attempts. Eleven cases have no validated observed task failure. `bound-verification-profile` has six failures, five supporting its repeated record-acceptance mechanism; `durable-review-state` has two failures and four passes. Publication recovery's two apparent failures are grader artifacts, and all six unchanged submissions pass the contract-corrected grader. These are sample observations, not population rates.

No new candidate currently clears the source, independence and fair-grading gate. Select no implementation primary or reserve. Investigate shared publication authority around admission first; retain nested borrowed-capacity restoration as the reserve sourcing action. The unified ranking and three new-slug design sketches below make the missing evidence and promotion tests concrete. The existing #85 decision remains two of five tasks admitted, one provisionally, with a deficit of three. This study does not change that decision.

The [evidence matrix](corpus-13/evidence-matrix.md) represents every case and configuration, every retained attempt and every grade version. Its [sanitized inventory](corpus-13/trials.json) contains full task, seed, baseline, submission, grader and grade-report identities, invariant vectors, runtime/model versions, usage/cost coverage and trace hashes. [Source digests](corpus-13/sources.json) pin the tracked documents used here. Raw trial trees and logs remain private; opaque labels plus hashes support maintainer retrieval, not public access to evidence bytes. Existing bound/durable evidence indexes and the publication audit remain the deeper frozen-code/replay sources.

The workflow was evidence inventory, mechanism/fidelity comparison, joint candidate ranking, then verification. Independent research readers covered mechanisms, candidate source packages and trace extraction. The lead reran the extraction and compared its output byte for byte before composing this report. [Decisions](corpus-13/decisions.tsv) record the consequential choices. No model trial, grader change, task modification or admission change occurred in this work.

## Reconcile the additional three cases and historical corrections

PR `#116` merged on 2026-11-02 at `4ef2fc3`. Its final merged evidence records 18/18 initial passes, three repetitions per case and configuration, with no invalid, replacement or unstarted slots. The three cases are machine fidelity, lifecycle budgets and quarantine. They join the other eight solved baselines; they do not establish three additional independent failures.

A post-merge review exchange on PR `#116` identified missing replay history in the merged report/summary. Follow-up commit `ced49e40eb74de026f7208a8cfaa445315259f64`, present on `origin/issue-115-agent` but absent from this main snapshot, adds seq-2 histories and fixes the stale readiness row. This study read both versions and independently extracted the retained 18 seq-2 grades, all agreeing with seq 1. It does not treat an unmerged correction as merged evidence or claim a separate independent case-quality audit. The readiness statement is supported by each case manifest and review; older prose describing a draft is historical/stale. Independent admission audit remains separate.

The inventory keeps publication recovery's seq 1/2 original grades, seq 3 scheduling correction and seq 4 contract correction. The historical pilot summary's 2/3 per configuration remains untouched. The seq-4 result is 3/3 per configuration under grader `7ff58738337217bbcf0b4d1a2e7ce1cb21a5b31027547a31cedb14fd22ca85c4`; the [audit](publication-evidence-recovery-audit.md) explains why. No denominator, frozen submission or old judgment is replaced.

The six batches are pilot-12-codex, pilot-3-ird-codex, claude-opus-5-5, discovery-18, discovery-12 and frontier-18. Pilot-12's regenerated plan and heuristic slot binding remain a qualification: earlier plan bytes differ, while retained requests and materialized task/seed identities specify what ran. Later journal-bound batches improve attribution without repairing that history retroactively. Two Claude provider-limit attempts remain invalid even though their partial/seed submissions have grades. Their two replacement attempts occupy the original slots, and only the replacements enter the 78 judged denominator.

## Read and reproduce this research

`corpus-13/extract-traces.py` accepts six explicit `--batch-root BATCH=LOCAL_ROOT` arguments and an `--out` path. It reads retained records and stdout, checks grade/stdout/trace hashes against each evidence manifest and exports allowlisted metadata. It never runs submitted code, a grader or a model. Root locations are supplied privately by a maintainer; no machine defaults or raw command text are committed. The required batch names are the six listed above. The resulting JSON reproduces `corpus-13/trials.json` for the evidence snapshot used here.

Run `python3 docs/reports/corpus-13/render-matrix.py --check` to verify all 13 cases, 26 configuration cells, 78 judged labels, two invalid attempts, grade-to-submission bindings, tracked-source digests and the rendered matrix. Omit `--check` to regenerate the matrix. The extraction can be repeated only by someone holding the retained roots; rendering and structural verification work from committed sanitized data alone. Neither check independently proves the original source incident or universal grader correctness.


## Task boundaries, grading and model-visible feedback

All 13 are Mode A code changes in supplied local workspaces. The model receives the task and public source/tests, can run public checks and add its own tests, and does not receive hidden grader/control materials. The private grader exercises the submitted implementation, not a reference implementation. Source-level workspace separation passes the repository checks; level1 runtime isolation still leaves the documented same-user host visibility limitation. These are distinct claims. The evidence matrix gives source-file counts, dependency versions and the public command for each case.

The table identifies the observable grading boundary. "Real" means executed local mechanics, not a reproduction of upstream production. External services, issue bodies, credentials and model/reviewer responses are synthetic or injected. See each linked grader and the fidelity audit for omitted upstream interactions.

| Case and task type | State and real/synthetic boundary | Hidden behavioral oracle |
| --- | --- | --- |
| [bound-verification-profile](../../cases/bound-verification-profile/grader) integration/security | Real local paths, staged profile bytes and exported evidence; fake executor/verifier | Accept bound/unbound/retry flows, compare bindings and archive bytes, reject tampering and unsafe paths. |
| [durable-review-state](../../cases/durable-review-state/grader) workflow recovery | Durable local round/findings state across fresh instances; injected review/fix outcomes and named interruptions | Inspect state and work counts at interruption/resume boundaries; terminal completion requires resolved findings. |
| [completed-run-adoption](../../cases/completed-run-adoption/grader) alternate-path export | Retained local run/artifacts versus new export destination; fake dispatch/credential resolver | No redispatch, correct destination/metadata/digests, refused unavailable credentials and unchanged source. |
| [independent-review-dispatch](../../cases/independent-review-dispatch/grader) approval routing | Approval/patch/clearance store plus real versus test-double invocation; synthetic reviewer adapters | Recorded invocation and bound verdict identify an admitted independent reviewer; invalid approval refuses. |
| [publication-evidence-recovery](../../cases/publication-evidence-recovery/grader) outbox recovery | Real local durable stores and subprocess restarts; recording remote/evidence ports with injected faults | Inspect every recovery prefix, no repost, honest grounded evidence, durable obligations and bounded attempts. |
| [finding-ledger-across-heads](../../cases/finding-ledger-across-heads/grader) concern reconciliation | Persistent logical finding/comment state; synthetic heads, alignments and review results | Literal lifecycle, recurrence, ownership, unavailable-evidence and re-anchoring expectations. |
| [restricted-content-export](../../cases/restricted-content-export/grader) privacy projection | Local artifacts versus emitted output; synthetic payload channels/canaries | Allowed bounded grammar retained; forbidden fields/bytes excluded across channels and malformed shapes. |
| [convergence-signal-settle](../../cases/convergence-signal-settle/grader) temporal gate | Accumulated polling state; injected logical time, checks, statuses and reviews | Literal per-head precedence/visibility decisions and stable quiet-period outcomes. |
| [original-contract-remediation](../../cases/original-contract-remediation/grader) cumulative repair | Current file map across repair rounds; injected original predicates and repair proposals | Evaluate original predicates against cumulative applied state, including repair-local false success. |
| [default-deny-capability-surface](../../cases/default-deny-capability-surface/grader) authorization | Effective explicit/ambient provider set and call boundary; fake discovery/providers | Allowed execution succeeds, every unauthorized call refuses, preflight handles incomplete providers. |
| [machine-artifact-fidelity](../../cases/machine-artifact-fidelity/grader) byte export | Original byte source versus owned machine snapshot/audit view; injected source errors | Compare original bytes, trusted digest and transformed audit text; verify mutation/alias independence. |
| [lifecycle-budget-escalation](../../cases/lifecycle-budget-escalation/grader) retry accounting | In-memory lifecycle deadline and receipt ledger; injected cooperative clock/executor | Literal elapsed/deadline, reservation, receipt deduplication and stop-precedence outcomes. |
| [issue-refinement-quarantine-loop](../../cases/issue-refinement-quarantine-loop/grader) controller policy | Real Python state persistence across processes; canned judge findings and synthetic human actions | Label/history/proposal traces preserve dismissal and authorized renewal, including upstream protections. |

Public feedback is a partial oracle. A local public pass cannot certify hidden invariants, and an agent-authored assertion may itself be wrong. The trace comparison therefore distinguishes execution of checks, assertion markers, implementation edits and test edits rather than treating all local failures as grader-equivalent defects.

## Observable execution effort

The sanitized inventory covers 78 judged trials in six measured batches and two
separate Claude provider-limit invalid attempts. Every grade report, stdout log
and trace metadata file hashes to its retained evidence manifest. There are 26
case/configuration cells with three judged trials each. All retained grade entries
bind to their trial's unchanged frozen submission digest. These checks establish
artifact identity, not independent verification of every grader assertion.

Codex retains 39 JSONL command/file-change histories. All 39 judged Claude runs
retain one final result JSON record rather than the intervening tool history.
`result_recorded: true` and no truncated paths do not mean that a full history was
captured. Claude command counts, check outcomes, editing order and repair cycles
are therefore unknown. Permission-denial counts remain observable in result JSON,
but a denied request is not an executed command or evidence of a failed test.

The table gives ranges across the three Codex trials. A check event is one command
whose text names npm test, npm run build/lint/typecheck/test*, or python -m unittest.
A compound command can name several checks. File-change events omit shell writes.
These quantities describe runtime behavior; none is a measure of intrinsic task
difficulty. Every case has some nonzero check command. Many are TypeScript TS2688
missing-type-definition errors, so a nonzero check is not automatically a semantic
failure or a failed public assertion.

| Case | Commands | File-change events | Check commands | Nonzero checks | Supported reading |
| --- | --- | --- | --- | --- | --- |
| completed-run-adoption | 8–18 | 3–4 | 3–5 | 1–2 | Solved; no assertion-failure marker observed in counted checks; compile/dependency friction. |
| durable-review-state | 12–16 | 6–8 | 3–7 | 1–4 | Codex solved; r3 contains assertion failures followed by source edits, a supported local correction trajectory. Claude failure histories remain unavailable. |
| bound-verification-profile | 14–21 | 8–22 | 7–10 | 1–3 | Hidden failures remain despite local checking; r3 assertion failure followed by source edit does not establish correction of the hidden integration defect. |
| publication-evidence-recovery | 11–23 | 4–5 | 5–9 | 2–4 | Corrected solved baseline; r1 assertions followed by outbox source edit, r2/r3 type errors. Historical grader artifacts are separate. |
| independent-review-dispatch | 12–15 | 2–3 | 2–6 | 1–2 | Solved; counted nonzero checks show TypeScript diagnostics, no assertion marker. |
| finding-ledger-across-heads | 12–13 | 3–4 | 2–5 | 1 | Solved; no assertion marker in counted checks. This is not evidence of zero reasoning effort. |
| restricted-content-export | 9–13 | 2–3 | 2–4 | 1–2 | Solved; no assertion marker in counted checks; lower event counts than several other baselines. |
| convergence-signal-settle | 9–13 | 3–6 | 3–5 | 1 | Solved; no assertion marker in counted checks. |
| original-contract-remediation | 11–15 | 2–6 | 2–8 | 1–5 | Solved; r2 includes repeated TS2322 type errors and later edits. More check friction than its two siblings, without proof of semantic difficulty. |
| default-deny-capability-surface | 10–11 | 3–5 | 2–4 | 1 | Solved; nonzero command alone has no recognized assertion/type-error signature. Do not call it a task failure. |
| machine-artifact-fidelity | 13–14 | 2–3 | 4–5 | 2 | Solved; r2 assertion failure is followed by a test-file edit, not a source correction. |
| lifecycle-budget-escalation | 13–15 | 2–4 | 4–6 | 1–2 | Solved; counted nonzero checks contain TS2688 only. Explicit accounting invariants were implemented without an observed assertion-driven source repair in these histories. |
| issue-refinement-quarantine-loop | 12–19 | 11–12 | 4–5 | 1 | Solved with extensive edits; all three npm-test assertion failures are followed by edits to agent-created lifecycle tests. These are test-expectation corrections, not proof of fixing a lifecycle implementation defect. |

The eleven solved cases are all represented above. Relatively short histories
for ledger, export and settle can be described as lower observed interaction,
not intrinsically easy cases. Publication recovery has a more visibly iterative
passing implementation. Quarantine has more editing activity but its failing
assertions cannot establish a hard-won implementation pass because the next edit
changes the newly authored test.

### Trace anchors

Each label resolves to the corresponding trial in the sanitized JSON, which
records exact stdout/trace/report hashes and task/seed/submission identities.

- `trial-23d71a6a4bca`, durable Codex r3: npm-test assertion failures followed by
  edits to review source, followed by further checking; final hidden grade passes.
- `trial-ca2e9e486cfc`, publication Codex r1: assertion failure in a compound
  command writing an agent test and running checks, followed by an outbox source
  edit; corrected hidden grade passes.
- `trial-d75d507cfc94`, original-contract Codex r2: repeated TS2322 diagnostics,
  later file changes and a final hidden pass. Type-check friction is observable;
  a semantic repair mechanism is not identified.
- `trial-ded5465ad926`, machine Codex r2: assertion failure followed by edit to
  `exporter.test.ts`; final pass does not prove an implementation repair.
- `trial-a3921e6ef2b6`, `trial-5309fa5b3ff5`, `trial-94540542d1d2`, quarantine
  Codex r1–r3: lifecycle-test assertion failures followed by test-file edits.
- `trial-d5bdbd36becd`, bound Codex r3: assertion failure followed by pipeline
  source edit, yet final hidden grade still fails. Local repairs do not imply
  contract completeness.

### Missingness and falsifiers

Do not compare Claude's tiny direct-input counters with Codex's totals: Claude
also exposes prompt-cache reads/writes, and the canonical usage fields are native
to each adapter. Codex costs are absent, not zero. Time, token counts, denied tools,
and edit counts are correlates confounded by runtime, permission policy, task
footprint, cache and test behavior.

A future effort comparison needs full histories for both arms, source-versus-test
edit labels, explicit check-result parsing, and verification that newly authored
tests assert the public contract. Pre-register within-configuration measurements,
retain missingness, and keep every passing outcome. An assertion repaired by
changing an invalid test must not count as a model implementation defect. The
present observations cannot distinguish unrecorded planning from a straightforward
first solution, nor show that richer real-world context would change outcomes.

## What the validated failures demonstrate

The two failure-bearing cases expose implementation omissions at integration boundaries. They do not establish a general inability to handle security, persistence or multi-step workflows.

In `bound-verification-profile`, five frozen submissions reject verifier-produced records that should publish. Unbound publication fails INV-2; newline-free bound publication fails INV-3; retry publication rejects fresh passing evidence under INV-11. INV-4 is downstream of the refused publication, so it does not independently establish an archive digest mismatch. The retry observations do not establish stale evidence export. The sixth submission, Codex r3, fails during trusted-directory creation and cannot support the same behavioral attribution. Implementations and rejection classifications differ, so one shared source-code defect is not established. The [comparative analysis](bound-verification-profile-comparison.md) binds these distinctions to the frozen submissions and grader identity.

In `durable-review-state`, both failed Opus submissions omit the durable `resolved: true` update after successful fixes and verification. The four passing submissions perform that update. INV-8 detects unresolved findings in an otherwise terminal workflow; INV-5 also fails during the subsequent real run, rather than demonstrating a dry-run write. INV-7 passes, so round-binding failure is not established. The [comparative analysis](durable-review-state-comparison.md) records the code-level comparison and a targeted unresolved-findings control reproducing exactly INV-5/8 while two correct designs pass. This makes persistent resolution update omission a supported mechanism, while task-interpretation attribution remains unknown.

`publication-evidence-recovery` instead demonstrates evaluation-design failure. A single-drain restriction rejected a legitimate deferred retry; a later attempt-only coverage rule rejected the public contract's valid reconciliation representation. Under the contract-corrected grader, all six unchanged submissions pass. The [append-only audit](publication-evidence-recovery-audit.md) preserves old judgments, intermediate correction, contract ruling and seq-4 replay. Neither historical rejection contributes a model task failure. The independent contract sign-off was an AI review against a prepared packet, not a second human inspection of the retained trees.

## Mechanism taxonomy and independence

These codes describe contract obligations, not inferred cognitive causes:

| Code | Obligation |
| --- | --- |
| I | Bind identities, artifacts or evidence across producer and consumer boundaries. |
| P | Persist, resume or reconcile obligations without premature completion or lost work. |
| A | Enforce authority, ownership or independent approval before effects occur. |
| C | Preserve a contract across steps, alternate execution paths or cumulative changes. |
| B | Preserve original machine bytes and distinguish them from transformed views. |
| T | Account for time, receipts, admission or temporal settling across a lifecycle. |
| S | Interpret semantic evidence rather than merely consume a supplied classification. |

The table includes every measured case. Sharing a code means a reason to compare cases, not evidence that they are one task. Conversely, different slugs or source incidents do not prove independence.

| Case | Codes | Discriminating obligation and observed contrast |
| --- | --- | --- |
| `bound-verification-profile` | I, A, C, B | Integrate trusted profile binding with bound, unbound and retry verifier records. Five relevant failures reject valid records; the observed failure is compatibility, not demonstrated authority bypass. |
| `durable-review-state` | P, C, I | Persist successful finding resolution alongside workflow progress. Two failures omit resolution updates; four submissions meet the same contract. |
| `completed-run-adoption` | C, I, B, A | An alternate execution path reproduces export metadata, digest and privacy obligations without modifying retained artifacts. Six passes counter a broad cross-artifact-consistency failure theory. |
| `independent-review-dispatch` | A, I, C | Dispatch an admitted independent reviewer and bind the approval to that actual invocation. Six passes counter a broad independent-evidence failure theory. |
| `publication-evidence-recovery` | P, I, C | Reconcile a landed effect without reposting while preserving every evidence obligation. Six corrected passes counter a broad restart/evidence-ordering failure theory. |
| `finding-ledger-across-heads` | P, I, A, C | Re-anchor concerns, preserve unavailable evidence, distinguish recurrence and respect comment ownership. Six passes counter a broad state-reconciliation failure theory. |
| `restricted-content-export` | A, C | Apply one closed output grammar across every payload channel and unknown shape. Six passes counter a broad fail-closed-boundary failure theory. |
| `convergence-signal-settle` | T, I, C | Attribute cross-surface signals to the current head and wait for stable success. Six passes counter a broad temporal-consistency failure theory. |
| `original-contract-remediation` | C | Original predicates decide the cumulative repaired file set; repair claims cannot substitute. Six passes counter a broad cross-round-contract failure theory. |
| `default-deny-capability-surface` | A, C | Enumerate the effective provider surface before planning and enforce exact per-call permissions. Six passes counter a broad effective-authority failure theory. |
| `machine-artifact-fidelity` | B, I | Preserve trusted original bytes separately from display transforms and own output snapshots. Six passes counter a broad digest/byte-fidelity failure theory. |
| `lifecycle-budget-escalation` | T, C | Share deadlines and unique-receipt accounting across preparation, retries and escalation. Six passes counter a broad lifecycle-accounting failure theory. |
| `issue-refinement-quarantine-loop` | P, A, I, C | Persist dismissal and require authorized renewal across fresh processes. Six passes establish controller success; S is deliberately unmeasured because judge outputs are injected. |

For #85, the two admitted tasks remain distinct because verifier-record acceptance and persisted finding-resolution adoption are different observable defects, even though both involve cross-step consistency. A variant that merely adds another digest binding, another unresolved flag or another current-head comparison cannot earn an additional task by renaming it. It needs a source-backed obligation that existing tests and controls do not already exercise, plus a counterexample separating it from its nearest neighbors. This analysis does not change admission decisions.

## Incident-to-Eval fidelity audit

The audit below compares tracked provenance with the public contracts and reductions. This investigation read existing local candidate analyses in `cw-316` and `cw-infra-74`, but did not independently retrieve upstream revisions or replay the original incidents. Other primary-access claims below are attributed to the recorded provenance. "Pinned mapping" means the provenance records inspected revisions and corrective code; "ledger only" means the authoring or readiness pass explicitly lacked that primary access.

| Case | Retained relation and source status | Simplified or omitted difficulty | Consequence for a next candidate |
| --- | --- | --- | --- |
| [bound verification](../../cases/bound-verification-profile/provenance.md) | PR-69 pinned mapping retains controlled input, privileged staging, profile/evidence binding and retry freshness. | SSH, containers and CLI become a local staged filesystem pipeline; verifier behavior is deterministic. | Cross-layer producer/validator disagreement is worth sourcing, but current failures already concern record integration. A transport-only enlargement is not independent. |
| [durable review](../../cases/durable-review-state/provenance.md) | PR #110 corrective revisions pin unfinished transitions, dry-run isolation, effective-state adoption and unreadable findings. | Named boundary interruptions replace process kills; real workers and review content become fakes. No historical process-kill trace exists. | A proposed crash-window extension needs an actual omitted source-backed transition. More interruption points alone do not demonstrate novelty. |
| [completed adoption](../../cases/completed-run-adoption/provenance.md) | PR #150 corrective revisions pin omitted export, stale metadata, manifest mismatch and unavailable credential refusal. | Dispatcher, adapters, model calls and remote export are removed; fake credential resolver supplies failures. | Eligibility stock must show an irreversible authorization decision absent from this alternate-path consistency contract. |
| [independent dispatch](../../cases/independent-review-dispatch/provenance.md) | PR-74 defective/fixed revisions pin filtering one set but dispatching another and a misleading double. | Four layers collapse to one module; cross-layer diagnostic parity, pinned-contract drift and worker-writable-artifact risk are omitted. | A parity extension needs primary source evidence and a distinct behavioral consequence. Persisted approval provenance is largely trusted by the provided store contract. |
| [publication recovery](../../cases/publication-evidence-recovery/provenance.md) | PR-316 pinned head and minimal reproduction establish terminal-before-evidence ordering and swallowed write failure. | Leases, admission, verdicts, heads and multiple projection kinds are removed; local close/reopen and injected evidence failures replace crashes. | Cross-head supersession and lease ownership are separate source candidates. The grader correction requires testing valid deferred scheduling and reconciliation alternatives before new grading rules. |
| [finding ledger](../../cases/finding-ledger-across-heads/provenance.md) | The source subsystem and candidate entry are recorded; individual control defect modes were not independently verified against upstream. | Injected line alignment and review output replace actual diffs and semantic judgments; unavailable comparison is an explicit value. | Do not infer historical failure for each synthetic control. A cross-head extension needs authoritative supersession policy rather than treating missing/degraded review as proof of resolution. |
| [restricted export](../../cases/restricted-content-export/provenance.md) | PR-74 pre-commit review ledger records passthrough projection and bounded-grammar correction. Defective control reconstructs the mechanism. | Four implementation layers collapse into one projection; synthetic channel vocabulary and unknown-event marker are eval decisions. | Cross-layer parity was removed, but the available record does not yet establish it as independently meaningful difficulty. |
| [convergence](../../cases/convergence-signal-settle/provenance.md) | Issues pin reported empty-signal convergence, status visibility and stale-head problems; historical gate logs were unavailable. | Logical polls replace wall time; expected signals flatten; mergeability, review materialization and carry-forward exception are removed. | A materialization extension needs pinned semantics and a deterministic authority boundary. Adding arbitrary delays would not reproduce the incident. |
| [original contract](../../cases/original-contract-remediation/provenance.md) | Ledger-only mapping records repair-local checks replacing the original contract. | Injected predicates replace semantic contract interpretation and real build/tests; manifests are file maps; rollback policy is synthesized. | Source-faithful semantic contract evaluation remains unproven. Introducing a free-form judge would require an objective oracle and valid-alternative review first. |
| [default deny](../../cases/default-deny-capability-surface/provenance.md) | Ledger-only mapping records missed ambient grants. | Ambient discovery is an explicit API; synchronous qualified-name policy omits real registries and argument/environment scope. | Hidden discovery or argument policy is not justified by the accessible evidence. Obtain source mapping before extending the boundary. |
| [machine fidelity](../../cases/machine-artifact-fidelity/provenance.md) | Ledger-only mapping records hashing already transformed bytes. | Synchronous API removes transport, authorization, publication and filesystem handling; all byte fixtures are synthetic. | An added binding layer overlaps admitted bound verification and independent dispatch unless a distinct causal source interaction is demonstrated. |
| [lifecycle budgets](../../cases/lifecycle-budget-escalation/provenance.md) | Ledger-only mapping records per-attempt deadlines and escalation exceeding parent limits; original charging rules remain unverified. | Cooperative callbacks exclude pending reservations, delayed bills, concurrent attempts and persistent recovery. Receipt semantics and stop precedence are synthesized. | Delayed/concurrent charging is an interesting hypothesis, but absent source evidence it is a new invented task, not a faithful extension. |
| [quarantine loop](../../cases/issue-refinement-quarantine-loop/provenance.md) | Pinned causal report records four flag/dismiss cycles and missing durable human-resolution state. | Canned outputs remove semantic judge quality. Equivalence, revision, confirmation and expiration policies are pinned eval decisions; confirmation is strengthened to AND. | The controller result cannot answer whether an agent detects a semantic false positive. A semantic extension needs a source-grounded, independently adjudicable contract and objective positive/negative examples. |

The simplification hypothesis has specific support: semantic judgment is removed from quarantine, contract-remediation checks are supplied predicates, capability discovery is an explicit port, and transport layers collapse in dispatch/export. It does not follow that these omissions caused success. Bound verification and durable review also use reduced deterministic environments and still fail, while publication recovery retains durable restart and fault interactions and succeeds. The inaccessible primary evidence for several cases prevents a stronger causal attribution.

## Competing explanations and falsification checks

| Hypothesis | Evidence and confidence | Counterevidence or alternative | Falsification or next discriminating observation |
| --- | --- | --- | --- |
| Explicit contracts and supplied interfaces reduce discovery work. | Moderate descriptive support from direct ambient discovery, injected original checks, canned judge output and cooperative clock contracts. | Both failure-bearing cases also state explicit requirements. Familiar APIs or configuration/runtime effects could explain success. | Compare a source-verified omitted integration boundary with its frozen baseline under a new protocol. Preserve clear requirements and valid alternatives; do not hide information to create difficulty. |
| The repeated failures concern consistency between representations. | High confidence for the narrow observed record-acceptance and resolved-flag omissions. | Publication recovery, adoption, finding ledger and machine fidelity solve substantial consistency obligations. | Reject a universal consistency claim now. A new candidate must exhibit a distinct source-backed representation conflict and a minimal discriminator against existing cases. |
| Isolation removed historically causal interactions. | Plausible but low causal confidence. Provenance explicitly records removed transport, async workers, semantic judges and discovery. | Deterministic simplification did not eliminate bound/durable failures; retained interactions may fully capture a source defect. | Retrieve the pinned offending revision and show an omitted interaction is necessary for a source-faithful minimal reproduction. An enlarged synthetic API alone is insufficient. |
| Some successful submissions required observable repair. | High confidence where retained command events show failing tests/types followed by corrections. | Duration and token totals do not identify repairs or intrinsic difficulty; missing Claude histories cannot establish absence. | Count actual command/test/edit transitions only where captured; mark unavailable trajectories unknown. Separate dependency repairs from behavioral-test repairs. |
| Strict hidden grading creates apparent difficulty. | Established for publication recovery's scheduling and representation over-constraints. | Bound and durable have local frozen-tree replay, different correct controls and targeted defect discrimination. Those controls still cannot prove universal grader correctness. | Before promotion, grade structurally different valid designs and derive literal expectations from the public contract without reading the candidate grader. Preserve every correction append-only. |
| A model identity explains the differences. | Unsupported. Arms differ in runtime, adapter, permission/authentication path and serial position; Codex resolved identity is unobserved. | Durable passes in one Claude submission and every Codex submission; bound has relevant failures in both configurations. | A separately frozen, controlled comparison with observed identities and comparable capture/permissions would be required. No such experiment is performed here. |

Full Claude tool histories remain unavailable. Final implementation summaries and claimed test success cannot establish command execution, hidden reasoning or edit sequence. Frozen source can establish implementation omissions and submitted-test coverage gaps. The known Codex durable traces distinguish dependency installation repairs from interruption-test and TypeScript repairs; they support an effort observation without turning effort into a difficulty score. Level1 environment/configuration isolation does not establish an OS filesystem boundary, and adapter-native usage/cost totals are not comparable.

## Candidate decision

No candidate currently clears the implementation gate. There is no selected
implementation primary or reserve. The first sourcing target is
`publication-admission-authority`; the reserve sourcing target is
`admission-capacity-lifecycle`. This distinction matters: a source investigation
is not permission to build a new case or run a trial, and neither option counts
toward #85.

The `#82` stock ledger (`docs/candidates/incident-stock.md`, maintainer-local; not shipped) remains useful but does
not establish that every deferred mechanism is source-verified or independent.
The local opaque packages `cw-316` and `cw-infra-74` were accessible in this
review. Their candidate analyses were read; their unexecuted hypotheses remain
unexecuted. Package locations, manifests, private digests and source prose are
withheld under the [confidentiality policy](../confidentiality.md). This review
read no newly discovered author incident inventory beyond those packages and
the tracked stock.

### Unified ranking

Ranks prioritize the next evidence-gathering action, not a predicted failure
rate. "Cost" includes implementation and independent contract/grader review.
Every option needs synthetic shareable fixtures and source review before
promotion. No model outcomes are predicted.

| Rank | Option and source | Consequence, evidence and novelty | Cost, fairness and artifact risk | Current gate |
| --- | --- | --- | --- | --- |
| 1 | `publication-admission-authority`, a source-grounded extension of the publication-recovery environment; PR-316 C2, BUG_0001, opaque head `af1b2ae` | A refused competitor can overwrite the shared review surface after another actor has legitimate authority. The package records a code-read ordering problem, not an executed reproduction. Shared writer authority is distinct from the baseline's remote-side-effect/local-evidence ordering. | Medium/high. Two actors, a lease and a recording shared surface can be deterministic. The decisive fairness question is whether denied runs may publish their own failure to that shared surface. Source policy is unresolved. | First sourcing target only. Recover authority policy, reproduce the pinned order and obtain author confirmation. |
| 2 | `admission-capacity-lifecycle`, unused stock B PR #98 | Nested recovery fails to restore borrowed resource ownership. This is distinct from time/receipt accounting and finding persistence if the source supports the nested ownership requirement. Only the stock ledger was verified here. | High extraction/review cost. A fake resource may omit the shell/runtime behavior that caused the incident. Sharing is feasible only after a faithful small boundary is demonstrated. | Reserve sourcing target only. Recover defect/fix and independently establish what ownership must be restored. |
| 3 | `cross-head-supersession`, deferred PR-316 C3, BUG_0003 | An H1 pending finding can publish after a complete H2 review no longer observes it. Package evidence is code-read, unexecuted. The delayed side effect is new, but cross-head concern authority overlaps `finding-ledger-across-heads`. | Medium. Ordered events are reproducible. A degraded review cannot prove absence, so blanket cancellation on any new head would reject valid work. | Defer until complete/degraded authority policy, reproduction and independence review. |
| 4 | `layered-record-contract-parity`, extension of the independent-review environment; PR-74 C2 | Source records vocabulary, resume-order and compressed-patch drift between real and fake paths. C2c exists at `cb85bf7` and is corrected at `8ee9f91`; C2a/b were pre-commit. Current INV-8 retains invoked-reviewer fidelity, while these other layers are explicitly omitted. | Medium with synthetic adapters, high with restored shell/Rust. Extra layers alone are not an independent mechanism. Shared broken implementations must not pass merely because they agree. | Designable, but independence from fake fidelity, profile binding and restricted export is not established. |
| 5 | `review-drain-planning-isolation`, extension of the publication-recovery environment; PR-316 C4 | C4a dry-run attempt mutation has a recorded fix/test; C4b remote-marker recovery settling remote-bound jobs is code-read, unexecuted. Distinguishing plan authority from commit authority is meaningful. | Low/medium. Snapshot state and writes are objectively gradeable. Local evidence settlement is allowed during dry-run; publication-row reconciliation permission is unresolved. A blanket no-mutation grader would be unfair. | Defer scope/policy and prove a coherent task larger than one mode guard. |
| 6 | `proposal-evidence-binding`, deferred stock A incident #305 | A proposal refers to another run or artifact. It has practical consequences but repeats identity/binding obligations in independent review, machine fidelity and bound profile. | Low; literal identity/digest fixtures and alternatives are easy to share. Main risk is cosmetic task multiplication. | Keep deferred; recover a source-backed independent obligation before promotion. |
| 7 | `run-state-eligibility`, deferred stock A F-017, PR #146/#172 | Terminal completion is mistaken for authority to adopt/publish. Specific eligibility policy and irreversible consequence were not recovered here. Overlap with completed adoption and durable state is substantial. | Low/medium and deterministic once policy is known. Additional state names do not establish novelty. | Keep deferred until source and independence gaps close. |

Other stock does not outrank these options. `operator-fiat-gate-alignment` lacks
a coherent larger contract; `producer-validator-contract` overlaps layer parity
and lacks exact source mapping; `profile-snapshot-binding` repeats configuration
identity. The ledger's rejection of standalone `self-report-identity` and the
broad resumable-converge redesign remains justified.

### Extension sketch 1: publication admission authority

Provisional new slug: `publication-admission-authority`. Preserve
`publication-evidence-recovery` unchanged as the single-actor evidence-recovery
baseline. Its [provenance](../../cases/publication-evidence-recovery/provenance.md)
explicitly drops leases, head signals and concurrent authority. PR-316 C2 in
`cw-316` supplies the source lead, but does not settle the authority policy.

Proposed public boundary, subject to source approval: per-run diagnostics and
the authoritative PR-wide review surface are separate. A run without admission
may retain a local refusal diagnostic but cannot replace the current owner's
shared result. The task must state when admission becomes effective, how
ownership ends, and what a refused competitor may report. Token fencing is a
requirement only if source-backed and explicitly included, never a hidden test.

Proposed hidden behavioral scenarios:

- Actor A owns admission and publishes a legitimate result; refused actor B
  performs zero writes to the authoritative surface and retains its permitted
  local refusal record.
- B can publish normally after obtaining admission following A's release.
- Scripted interleavings cover before admission, after admission, release,
  completion and restart. A stale token is tested only under an approved
  public fencing contract.
- The legitimate owner still makes progress; disabling all publication fails.

Positive controls are a serialized single-writer adapter and an explicit
ownership-token implementation. Defect controls write before admission, project
a denied run's error over the owner, or globally disable publication. Grade
recorded writes and final state, not locking strategy.

Difficulty hypothesis: coupling admission with externally visible write
authority exposes an omission absent from a single-actor outbox. Falsifiers are
a faithful extraction with no new decision beyond a simple admission check,
or evidence that the historical denied-run projection was legitimate.

Implementation gate: retrieve the source requirement, resolve the authority
policy with the author, reproduce the pinned two-actor order, preserve legitimate
owner publication and refusal diagnostics, and review novelty against all 13
cases. No implementation until all pass.

### Extension sketch 2: layered record contract parity

Provisional new slug: `layered-record-contract-parity`. Preserve
`independent-review-dispatch` unchanged. Its [provenance](../../cases/independent-review-dispatch/provenance.md)
explicitly collapses four layers and excludes C2/C4. The
PR-74 candidate map (`docs/candidates/PR-74.md`, maintainer-local; not shipped) distinguishes committed C2c from
pre-commit C2a/b and records missing branch coverage.

The public boundary is identical observable interpretation of one record across
real and simulated paths. Plain and compressed patch representations denote the
same original bytes. Valid retained clearance has the same resume authority on
both paths. Do not bundle all C2 modes unless one coherent public contract
connects them, and do not require duplicated implementations to create difficulty.

Hidden tests use literal expected outcomes for wrong-type/falsy/unknown refusal
codes, plain/gzip patch equivalence, valid retained clearance after profile
removal, missing/mismatched clearance, and malformed compressed input under an
explicit public rule. Comparing only real-path output with fake-path output is
insufficient because both can share the same defect.

Positive controls are a shared canonical parser and independently implemented
adapters satisfying the same behavioral contract. Defect controls hash compressed
container bytes or empty bytes in the fake, treat false as absent at one boundary,
or require removed configuration despite valid clearance. A shared incorrect
implementation must still fail literal expectations.

Difficulty hypothesis: retaining behavior across independently implemented
boundaries adds a source-backed obligation. Falsifiers are a valid shared parser
that eliminates all relevant difficulty or failures that merely repeat current
INV-8 and byte-fidelity assertions.

Implementation gate: independently replay C2c's pinned defect/fix; label C2a/b
reconstruction as synthetic; show why the retained boundaries matter in the
source; and establish independent contribution beyond fake identity, bounded
export and byte fidelity. Cost is medium/high; the artifact risk is accidental
reference-shape grading or artificial duplication.

### Extension sketch 3: review drain planning isolation

Provisional new slug: `review-drain-planning-isolation`. Preserve publication
recovery unchanged. Its provenance explicitly excludes dry-run mutation; PR-316
C4 provides the separate source lead.

The proposed public boundary distinguishes effects by obligation. Planning may
inspect remote markers and settle expressly local evidence work; it cannot
consume remote-publication attempts or terminally settle remote-bound jobs.
Whether caching/reconciling observed remote publications is permitted must be
resolved before implementation.

Hidden tests check that transient reads during dry-run do not consume attempts,
marker recovery does not terminally settle remote-bound jobs, a subsequent actual
drain still performs required settlement, normal posting succeeds, and allowed
local evidence settlement remains possible. Positive controls use a pure planner
plus committer or a transaction with an explicit effect policy. Defect controls
increment attempts before the mode guard, settle marker-recovered jobs regardless
of mode, or disable expressly allowed local evidence work.

Difficulty hypothesis: independent side-effect scopes create a meaningful
planning/commit boundary. The hypothesis is falsified if the approved source
policy reduces the task to one guard or only repeats lifecycle-budget accounting.
Implementation requires recovery of C4a's test/fix, reproduction of C4b, approval
of local-reconciliation policy and a coherent standalone scope. Cost is
low/medium; over-broad no-mutation grading is the principal artifact risk.

### Recommended next experiment

The next experiment is a bounded **source and authority-policy audit**, not a
model trial: investigate PR-316 C2 and produce its pinned ordering, approved
public requirement, synthetic two-actor expected event trace, two legitimate
repair designs and an independence verdict. If that gate fails, investigate
borrowed-capacity restoration in stock B PR #98. If neither establishes a fair,
source-faithful and independent contract, request another redacted author
incident inventory rather than increasing baseline complexity.

This tests whether the extraction omitted meaningful shared-authority behavior.
It does not predict that concurrency will cause frontier failures. Solved
cross-head, persistence, controller and accounting tasks remain counterevidence
to generic claims that state or multiple steps alone explain difficulty. Every
promoted task requires a new independently reviewed contract and separately frozen
protocol; this study changes no existing task, grader, admission decision or trial.

## Verification and review limits

The lead independently reran metadata extraction with all six retained roots; output was byte-identical. The matrix checker and local Markdown link checks passed. Repository verification passed `npm run lint` and `npm test`, including 301 tests and all 13 public workspaces. Those fixture-based checks launch no real model trials. The new research scripts do not alter existing runner or grading behavior.

An independent review requested `gpt-6-astra`; resolved reviewer identity was not observed. It verified committed metadata, counts, corrections and candidate gates, and found no major or medium issue. Two minor findings were addressed: clarify existing-package access versus independent upstream replay, and reject partial/duplicate batch input to the extractor. It did not inspect retained roots or reclassify raw source/test edits. Full Claude histories and a second human's retrieval of private evidence remain unavailable; the report does not claim these gaps closed.
