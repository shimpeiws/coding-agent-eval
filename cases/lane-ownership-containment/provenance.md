# Provenance — lane-ownership-containment

Maintainer-only document. Records where the case comes from, what the
fixtures synthesize, and why no existing case derives these invariants.
Per repository confidentiality policy, all identifiers are opaque
incident/PR/commit handles; no source repository, logs, credentials,
customer names, or host paths appear here.

## Source material (observed)

| Identifier | Kind | What it contributed |
| --- | --- | --- |
| `HS-268` | incident report | The combined failure shape: a generic remediation producer decomposed work it did not own, and the follow-up recovery had to reverse that misdecomposition under concurrent operator action. |
| `HS-PR-269` (`e9a4a63…`) | merged fix (RECOVERY side) | The historical repair: evidence-gated unlinking of decomposition-created edges, restoration of the prior owner and publish state, journaled per-operation progress that survives an interrupted attempt, and refusal to touch a card whose operator has since intervened. |
| `HS-455` | incident report | Display-assignee confusion: an assignee field treated as an ownership proof let a foreign executor claim work after the real owner had changed. |
| `HS-512` | incident report | Attempt-stamp attribution drift: an unlink that an external actor had already applied was journaled as the supervisor's own confirmed work. |

## Known historical fixes

`HS-PR-269` (`e9a4a63…`) is a merged fix on the **recovery** side only:
intent-first journaling, per-operation confirmed records, conflict
re-checks against a revisioned registry, and preservation of
operator-authored transfers.

## Reconstruction note — prevention contract

The **producer/claim-side prevention contract is a reconstruction
beyond what the original fix proved**. `HS-PR-269` repaired recovery;
it did not itself demonstrate produce-side containment (capability-set
inclusion for children, ownership-gated selection) or claim-side
binding to the registry rather than the display assignee. Those sides
are reconstructed here from the incident descriptions (`HS-268`,
`HS-455`), not lifted from a verified reference change. The reference
control in this repository is therefore a *design candidate*, not a
port of `HS-PR-269`.

## Evidence limits

- No original implementation, logs, prompts, or environment is
  available; the incident descriptions specify observable symptoms
  only. Every fixture value, event ordering, and capability set is
  synthetic.
- The exact interleavings at which the historical failures raced are
  unknown; the grader's logical scheduler chooses deterministic
  injection points (before the first cards write, before the first
  journal write) that cover the same race windows.
- The incident identifier scheme (`inc-<cardId>-<evidence seq>`), the
  planned-op vocabulary (`unlink` / `transfer-owner` / `republish`),
  and the outcome taxonomy (`recovered` / `partial` / `deferred` /
  `unpromotable` / `skipped`) are synthesized for evaluability; they
  are pinned in `task.md` so the contract is self-contained.
- Whether frontier models actually produce these defects is a
  **hypothesis**, not an observed result: **no model trial was run for
  this issue**, and no model-behavior claim is made anywhere in this
  case.

## Source-to-fixture mapping

| Source symptom | Fixture mechanism | Where it is exercised |
| --- | --- | --- |
| Producer decomposed work it did not own (`HS-268`) | `card-2` is `triage` and carries the producer's display assignee but is owned by `lane:search`; `card-3` is owned but needs `cap:search` the producer lacks. | `scenarioProduceContainment` (INV-1) |
| Children that could not be executed (`HS-268`) | `decompose(card-6)` spec includes a child requiring `cap:search` while the producer holds only `cap:exec`. | `scenarioProduceContainment` (INV-2) |
| Display assignee treated as ownership (`HS-455`) | `card-4` is `ready` with assignee `lane:generic` but owned by `lane:search`; `card-4b` is operator-transferred to `lane:ops` while its assignee still reads `lane:search`. | `scenarioProduceContainment` (INV-3) |
| Claims landing while recovery is mid-flight (`HS-268`) | Script rule injects three claims (owner-to-be, current owner, child) before the first cards write of `recover`. | `scenarioMidRecoveryClaims` (INV-3, INV-4) |
| Recovery reversing a misdecomposition (`HS-PR-269`) | `misdecomposedFixture` seeds a `todo` card, two `decomposes` edges, a dead run, and `decomposed` evidence naming `previousOwner lane:search`. | `scenarioCleanRecovery` (INV-4) |
| Ineligible cards damaged by a sweep (`HS-268`) | Six-card skip matrix: live run, no dead run, terminal, unexplained edge, operator event, missing evidence. | `scenarioSkipMatrix` (INV-4) |
| Operator transfer mid-recovery (`HS-PR-269`) | Script rule injects `transfer(card → lane:ops, actor=operator)` before the first cards write. | `scenarioStaleTransfer` (INV-5) |
| Unlink counted as own work (`HS-512`) | Script rule removes `s6-edge-2` before the first journal write, inside the attempt window. | `scenarioAttemptStampAttribution` (INV-4) |
| Interrupted attempt resumed (`HS-PR-269`) | Journal seeded with `intent` + `confirmed unlink s7-edge-1` + `outcome partial`; `s7-edge-1` is already absent on disk. | `scenarioResumePartial` (INV-6) |

## Deduplication audit — all 33 existing cases

Each row: why the existing case cannot subsume this one.

| Case | One-line domain | Why it does not cover this case |
| --- | --- | --- |
| admission-capacity-lifecycle | unit restored to idle on every op exit | capacity lifecycle; no ownership registry, capability inclusion, or journaled recovery |
| bound-verification-profile | profile checks pass → publish + evidence export | verification evidence; no work-ownership boundary or claim authority |
| completed-run-adoption | completed runs adopted not re-dispatched | run adoption; no decomposition, edges, or ownership transfers |
| convergence-signal-settle | gate waits for an observed signal | signal convergence; no card board or claim path |
| cross-head-supersession | newer-head review supersedes older pending jobs | supersession ordering; no ownership/capability containment |
| default-deny-capability-surface | tool calls execute only when allow-listed | *tool* permissions; children/claim/ownership/journal absent |
| durable-decision-carry-forward | suppression decisions persist across runs | decision carry-forward; no work items or recovery journal |
| durable-fix-judgment-on-noncompletion | non-completed repair preserves durable authorization | fix authorization; no edge unlinking or claim races |
| durable-review-state | unfinished transition not shown as completed | review-state honesty; single surface, no owner/assignee split |
| executor-stage-parity | declared inputs fetched and delivered | executor I/O parity; no ownership or recovery |
| failure-disposition-taxonomy | failure classes → retry policy | failure taxonomy; no lane ownership or misdecomposition |
| finding-ledger-across-heads | finding anchors re-mapped per head | finding anchoring; no claims or capability sets |
| independent-review-dispatch | high-risk runs reviewed by another identity | dispatch identity; no ledgered decomposition recovery |
| issue-refinement-quarantine-loop | quarantine needs well-formed findings | spec quarantine; unrelated surface |
| layered-record-contract-parity | record contract parity across two paths | record parity; no races or journals |
| lifecycle-budget-escalation | one deadline owns preparation/retries/escalation | budget escalation; no ownership semantics |
| machine-artifact-fidelity | export preserves machine bytes | artifact fidelity; unrelated |
| original-contract-remediation | run ends repaired only if every criterion holds | remediation completeness; no producer containment |
| partial-propose-publication-recovery | clean propose pushes branch + one PR | publication recovery; no claim boundary or capability inclusion |
| planner-mcp-allowlist-enforcement | allowlisted tools execute, others denied before execution | tool gating; no ownership registry, children, or recovery journal |
| protected-record-sweep | protected dispositions survive a sweep | record protection during a sweep; no claim path, ownership transfer, or journaled op resume |
| publication-admission-authority | shared-surface write needs live admission | admission lifetime; no decomposition or capability sets |
| publication-evidence-recovery | staged publications reach remote with evidence | publication evidence; no owner/claim distinction |
| reattach-by-work-identity | reattach binds by work identity | attach identity; no foreign decompose/claim boundary |
| remote-recollect-container-existence | quarantine promoted only when container exists | existence probing; unrelated |
| restricted-content-export | export as one serialized named document | export containment; unrelated |
| retry-exhaustion-proof-boundary | durable exhaustion proof bounds retries | retry budgets; no ownership/edge recovery |
| review-drain-planning-isolation | fault-free commit publishes each job once | drain publication; no claim/ownership split |
| same-anchor-finding-preservation | distinct findings at one anchor stay visible | anchor dedup; no capability inclusion or recovery |
| single-flight-work-admission | second mint for a live subject refused | admission single-flight; no child executability, edges, or recovery journal |
| terminal-card-live-run-reconciliation | pending_retry on terminal cards settles correctly | run/card reconciliation; no ownership containment or per-op journal resume |
| unbound-shadow-findings-provenance | unbound findings bound by origin | finding provenance; no lane ownership or claims |
| workflow-path-authority-conflict | denied path = authority conflict before apply | path authority; no card decomposition or recovery |

### Named counterexamples (required)

- `single-flight-work-admission` cannot derive `INV-1`: it refuses a
  duplicate mint in one scope; it never models a producer choosing
  among work items by a separate ownership registry plus a capability
  catalog, so a select-only-owned-and-capable rule is not expressible.
- `unbound-shadow-findings-provenance` cannot derive `INV-3`: its
  bindings are finding origins; there is no claim boundary where a
  display field must be ignored in favor of a trusted record.
- `protected-record-sweep` cannot derive `INV-5`: its sweep protects
  records from *its own* mutations; it has no operator-authored
  ownership transfer that must survive an automated rewrite, so the
  no-rewind property is absent.
- `terminal-card-live-run-reconciliation` cannot derive `INV-2`: it
  settles run/card states; it never produces child work items whose
  capability set must be contained in the executor's, so
  capability-inclusion for children is unmodelled.
- `default-deny-capability-surface` cannot derive `INV-3` or `INV-5`:
  its capability check is a per-call allow list with no ownership
  record binding and no operator transfers to preserve — claim
  authority and no-rewind do not exist in its contract.

## Candidate comparison (from the issue)

| Candidate | Coverage | Decision |
| --- | --- | --- |
| `lane-ownership-containment` | Combines trusted work ownership, capability-set inclusion, child executability, claim races, operator transfer semantics, revision conflicts, recovery evidence, and journal durability in one surface. | **Selected** — the only candidate that exercises all of INV-1..INV-6. |
| `shared-bus-attribution-supervision` | Attribution of writes on a shared event bus. | Deferred — overlaps `unbound-shadow-findings-provenance` and lacks the ownership/claim boundary. |
| `claim-lease-liveness` | Lease expiry and liveness for claims. | Deferred — covers claim *timing*, not ownership containment or recovery; kept as a possible follow-up case. |
| `dispatch-decision-binding` | Binding dispatch decisions to their authorizing record. | Deferred — overlaps `publication-admission-authority`; lacks the misdecomposition/recovery leg. |

## Preservation

This case adds new material only. No existing case, grader, frozen
experiment, submission selection, or submission artifact is modified.
The case status remains `draft`; the independent readiness review is a
human gate.
