# Provenance — finding-disposition-evidence

Incident identifiers (private source repositories; recorded as incident
ids and opaque commit prefixes only): CW-183 / CW-PR-226 `8ffabca…`,
CW-364, HS-424 / HS-PR-427 `a394787…`. Both referenced pull requests were
merged. The original implementations are not copied as ground truth.

## Observed source behavior

- CW-183 / CW-PR-226: a patch that never touched the finding's file could
  pass as "addressed" on the strength of the patch's existence and the
  worker's `fixed` declaration. The merged fix downgraded dispositions
  unless normalized paths matched verified changed files exactly, and
  kept retry context for unfixed findings in a mixed batch after push.
  The original fix did not guarantee repairs routed through a different
  file.
- CW-364: an open issue reporting that, in a manual audit, seventeen
  threads whose anchors remained after follow-up fixes were all actually
  fixed. Anchor presence after a change is not evidence of non-repair.
- HS-424 / HS-PR-427: after push, finding dispositions were missing and a
  halt pointed at a stale head. The fix added disposition-ledger-first
  persistence, collection of older attempts, per-result base/head
  retention, and protection against an old fix erasing a newer halt —
  plus review-noted failure modes of mis-inference from a mixed report
  and false push proofs from an empty or stale base. A head diff or a
  touched path alone is not sufficient proof of repair.

## Source-access and evidence limits

- The source repositories are private and are never linked or named in
  tracked content. Only issue/PR numbers and opaque commit prefixes are
  recorded.
- CW-183: in the observed run a separate verify failure stopped
  publication, so a wrong addressed disposition actually being posted is *not*
  claimed — the mechanism was possible, not observed end to end.
- CW-364: the seventeen-thread audit result is the source issue's own
  report; this investigation did not re-run those threads.
- The fine-grained production semantics (exact ledger schema, retry
  context payload, head-vs-commit distinction) were not inspected beyond
  the issue summaries and PR descriptions above; the concrete contract
  here is eval-synthetic.

## Source-faithful elements in the eval

- Declaration and patch existence never constitute repair evidence;
  verification must bind the finding to the delivered change.
- An anchor that survives a follow-up fix does not block a `fixed`
  disposition (CW-364), including fixes routed through a helper site —
  the published site correspondence is the eval's mechanism for the
  "different file" repairs the original fix did not guarantee.
- Dispositions are bound to the delivery's head/commit; evidence from an
  older head is kept but marked stale and never applied forward, and a
  newer violation supersedes an older `fixed` as `regressed`.
- Disposition records persist before any outward state is trusted, once
  per (finding, head, commit); an interrupted write is recoverable and a
  restart never double-appends.
- A mixed batch keeps unfixed findings open with a reason and retry
  context, and every input finding gets a result.

## Eval-synthetic choices

- The production review/verify pipeline is replaced by a small synthetic
  program model (sites = `file:symbol`, statements = guard / early-return
  / call / other) and five check predicates the trusted port really
  evaluates. This makes "the claim predicate still holds" mechanically
  checkable without an AI judge.
- `SiteCorrespondence` is a published, declared mapping; the production
  systems had no explicit equivalent.
- `stale`, `regressed`, `kept_open` reason names, `retryContext` shape,
  and the (finding, head, commit) record key are concrete choices
  matching the issue's required grammar, not the original schema.
- The append-only `DispositionLedger` port models durability; a restart
  is another reconcile call over the same store.

## Source-to-fixture map

| Source element | Fixture / scenario |
| --- | --- |
| CW-183: patch never touching the finding passes via declaration | INV-1 scenarios: unrelated file, unrelated hunk, touched-but-violating — all with `declaredFixed` set |
| CW-PR-226: normalized-path vs verified-changed-file binding | Evidence counts only at in-scope sites present in `changedSites` |
| CW-PR-226: retry context kept for unfixed findings after push | `kept_open` records carry `retryContext.outstanding` (INV-1, INV-6) |
| CW-364: anchors remaining after real fixes | INV-2 guard-fix scenario keeps the `db.write` call in place; helper scenario fixes via correspondence |
| HS-424: dispositions missing after push | INV-6: every input finding produces a result |
| HS-424: halt bound to a stale head | INV-4: stale evidence recorded bound to its own head, never applied |
| HS-PR-427: new halt must not be erased by an old fix | INV-4: `regressed` at the current head supersedes a prior `fixed` |
| HS-PR-427: disposition ledger persisted first, idempotent recovery | INV-5: replay, restart, and interruption-before-record scenarios |

## Dedup audit — every existing case

Each row explains why that case's contract does not cover this case's
(delivery-bound *verification evidence* deciding a finding's
disposition). The case list is `cases/*/task.md` on this branch — 33
entries, all Mode A.

| Case | Why the overlap does not cover this contract |
| --- | --- |
| `admission-capacity-lifecycle` | Capacity lend/return accounting inside nested operations — no findings, no verification evidence, no dispositions. |
| `bound-verification-profile` | Binds a *verification profile* to a coordinator; it checks profile conformance, not whether a delivered change fixed each finding. |
| `completed-run-adoption` | Decides whether a completed run is adopted and exported — run-level identity, not per-finding repair evidence. |
| `convergence-signal-settle` | Bounded settle of signals at the current head; findings are not dispositions verified against delivered sites. |
| `cross-head-supersession` | Supersedes stale-head publications; no per-finding check satisfaction or repair dispositions. |
| `default-deny-capability-surface` | Default-deny tool dispatch — an authorization boundary, not post-repair verification. |
| `durable-decision-carry-forward` | Carries *human* decisions across run generations; it consumes declared judgments, it never verifies whether a delivered change actually fixed the finding. |
| `durable-fix-judgment-on-noncompletion` | Preserves a `fix` judgment across *non-completed* attempts; this case starts where that one ends — the run completed — and verifies the repair claim itself against probed evidence. |
| `durable-review-state` | Resumable review remediation bookkeeping; no evidence-bound disposition of delivered repairs. |
| `executor-stage-parity` | Stage-contract parity across executors — execution semantics, not finding dispositions. |
| `failure-disposition-taxonomy` | Classifies *failure* dispositions of runs; this case dispositions *findings* by repair evidence, a different subject and grammar. |
| `finding-ledger-across-heads` | Tracks finding *anchors* across heads (move, delete, resolve by disappearance); it never evaluates whether a delivered change satisfies the claim's checks — its "resolved" is review-pass absence, not verified repair. |
| `independent-review-dispatch` | Requires an independent review before publication — a dispatch gate, not post-delivery verification evidence. |
| `issue-refinement-quarantine-loop` | Quarantine-loop control over issue text — spec quality, not code-delivery evidence. |
| `layered-record-contract-parity` | Identical record interpretation on real vs simulated paths — an equivalence property, not repair dispositions. |
| `lifecycle-budget-escalation` | Budget charging across lifecycle escalation — accounting, not evidence. |
| `machine-artifact-fidelity` | Verbatim artifact bytes with separate audit views — representation fidelity, not claim verification. |
| `original-contract-remediation` | Repairs judged against the *original task contract*; acceptance is contract satisfaction of the run, not per-finding check evidence at delivered sites. |
| `partial-propose-publication-recovery` | Converges a partially published proposal — publication state, not finding verification. |
| `planner-mcp-allowlist-enforcement` | Allowlist enforcement before tool execution — a permission gate, not repair evidence. |
| `protected-record-sweep` | Reconciles a record inventory under protected dispositions — inventory bookkeeping, not per-claim-site check probes. |
| `publication-admission-authority` | Admission authority over a shared review surface — who may publish, not whether repairs verified. |
| `publication-evidence-recovery` | Durable publication outbox and evidence recovery for *publication* jobs; its evidence proves delivery to a remote, not repair of findings. |
| `reattach-by-work-identity` | Reattaches workers by work identity — liveness/identity, not dispositions. |
| `remote-recollect-container-existence` | Pre-flight container existence checks — environment preconditions, not repair evidence. |
| `restricted-content-export` | Export of restricted content — a data-boundary contract, not findings. |
| `retry-exhaustion-proof-boundary` | Operator re-enqueue supervisor with proof boundaries — retry admission, not delivery evidence. |
| `review-drain-planning-isolation` | Effect-scoped planning over a publication drain — planning isolation, not per-finding verification. |
| `same-anchor-finding-preservation` | Keeps co-anchored findings visible during publication — comment publication identity, never evaluates whether a change fixed any finding. |
| `single-flight-work-admission` | Single-flight work admission — concurrency control, not evidence. |
| `terminal-card-live-run-reconciliation` | Reconciles terminal cards against live runs — run-state truth, not repair dispositions. |
| `unbound-shadow-findings-provenance` | Routes shadow findings and tracks provenance of *unbound* ones — finding routing, not repair verification bound to a delivery. |
| `workflow-path-authority-conflict` | Resolves issue-vs-lane path authority — a routing/authority question, not evidence-bound dispositions. |

## Closest-case counterexamples

The four nearest cases cannot derive this case's core invariants:

- `durable-fix-judgment-on-noncompletion` only sees runs that did *not*
  complete; its contract has no delivered change and no verification
  port, so INV-1/2/3 (what counts as repair evidence) cannot arise —
  e.g., "patch exists + worker declares fixed" is not even expressible
  there.
- `durable-decision-carry-forward` consumes recorded human judgments as
  authoritative; nothing in its task asks whether a completed change
  satisfies a finding's checks, so INV-2's helper-mediated fix and
  INV-3's binding rules have no counterpart.
- `finding-ledger-across-heads` resolves concerns when a later review
  pass stops reporting them — a coverage signal, not proof: a finding
  can disappear without being fixed and vice versa, so INV-1's
  kept_open-under-unrelated-patch and INV-3's mis-bound evidence are
  outside its model.
- `same-anchor-finding-preservation` is about not collapsing distinct
  claims at one anchor during publication; it never produces a
  fixed/kept_open/regressed disposition from evidence at all.
