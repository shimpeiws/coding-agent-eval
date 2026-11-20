# Provenance — diff-header-attribution-boundary

Incident identifiers (private source repository; recorded as issue/PR
numbers only): CW-366, CW-PR-367. The referenced pull request was
merged. The original implementation is not copied as ground truth.

## Observed source behavior

- CW-366 / CW-PR-367: during a review of a patch-ingest change, a
  reviewer found that added hunk lines whose text looks like unified-diff
  file metadata could be mistaken for real file headers. Content that
  followed such a line could then be attributed to a different file than
  the one the hunk actually belongs to — in the reported scenario,
  production credential content received fixture attribution and evaded
  the credential check applied to production paths. The initial repair
  missed the same boundary. This case models that attribution boundary:
  the only thing that opens a file section is a real header outside any
  hunk's declared line budget.
- A second upstream review thread contested what to do with credential
  content discovered inside rejected patches (quarantine/retention).
  That question is **out of scope** here; this case covers only
  attribution and accept/refuse.

## Source-access and evidence limits

- The source repository is private and is never linked or named in
  tracked content. Only issue/PR numbers are recorded.
- The production pipeline's real parser, storage layer, and credential
  rules were not inspected beyond the review descriptions; the patch
  grammar, fixture policy, credential pattern, and report shapes here
  are eval-synthetic.
- The candidate is a frontier-failure hypothesis: it was selected from
  review evidence, not from a measured model failure.

## Source-faithful elements in the eval

- Header-looking added lines inside a hunk are content, not structure;
  misattributing them lets production credential content take fixture
  attribution.
- The same misattribution existed on both the capture side and the
  verify side of the boundary; both paths are exercised and must agree.
- A credential-bearing addition to a production path is rejected;
  fixture paths are exempt only under a documented policy.

## Eval-synthetic choices

- The production diff-ingest machinery is replaced by a small documented
  unified-diff grammar (file headers, extended headers, `---`/`+++`
  markers, counted hunks, `\` markers, metadata-only renames).
- The fixture policy is a documented first-segment rule
  (`policy.fixtureRoots`), and credential detection is a provided
  `isCredentialLine` helper so that grading isolates the attribution
  boundary, not pattern-matching.
- `verifyPatch`/`capturePatch`, `FileVerdict`, `VerifyReport`,
  `CapturedWrite`, `CaptureReport`, `CaptureStore`, and
  `PatchSyntaxError` are concrete contract choices for the eval, not the
  original schema.

## Source-to-fixture map

| Source element | Fixture / scenario |
| --- | --- |
| CW-366: header-looking added lines mistaken for file metadata | INV-1 scenarios: added/removed/context lines shaped like `diff --git`, `---`, `+++`, `@@`, `index` inside a hunk budget |
| CW-366: production credential content received fixture attribution | INV-2 trap fixture: a production hunk embeds a fake fixture section followed by `API_KEY=` content |
| CW-PR-367: the initial repair missed the boundary | `controls/defective`: prefix-stripped structure detection |
| Upstream: capture and verify share the boundary | INV-4 parity battery over every scenario patch |
| Upstream: credential policy applies to production paths | INV-2 refusals; INV-3 fixture-policy boundary cases |

## Dedup audit — every existing case

Each row explains why that case's contract does not cover this case's
(diff-structure *boundary parsing* deciding file attribution before a
path policy is applied). The case list is `cases/*/task.md` on this
branch — 42 entries, all Mode A.

| Case | Why the overlap does not cover this contract |
| --- | --- |
| `admission-capacity-lifecycle` | Capacity accounting inside nested operations — no patch parsing or path attribution. |
| `approved-issue-patch-resume` | Resume classification over an issue-patching ledger — history bookkeeping, not a counted-line diff grammar or path attribution. |
| `bound-verification-profile` | Profile conformance binding — not diff structure. |
| `completed-run-adoption` | Run adoption eligibility — not content attribution. |
| `convergence-signal-settle` | Signal settling at a head — no diff grammar. |
| `cross-head-supersession` | Stale-head publication supersession — different boundary. |
| `default-deny-capability-surface` | Capability allow/deny — an authorization gate, not a parser boundary. |
| `durable-decision-carry-forward` | Carries human decisions across generations — no patch ingest. |
| `durable-fix-judgment-on-noncompletion` | Judgment persistence across attempts — no diff parsing. |
| `durable-profile-recovery-consumption` | Recovery-intent consumption against launch capacity — ledger semantics, not patch text or line attribution. |
| `durable-review-state` | Review bookkeeping — not content classification. |
| `executor-stage-parity` | Stage-contract parity — not a text grammar boundary. |
| `failure-disposition-taxonomy` | Failure classification — not file attribution. |
| `finding-disposition-evidence` | Verifies repairs against findings — consumes evidence, not diff text. |
| `finding-ledger-across-heads` | Finding anchor tracking across heads — never parses patch structure. |
| `independent-review-dispatch` | Review dispatch gating — unrelated. |
| `issue-refinement-quarantine-loop` | Spec quarantine control loop — unrelated. |
| `lane-ownership-containment` | Lane-bounded card supervision over durable stores — no diff grammar or line attribution. |
| `layered-record-contract-parity` | Record parity across real/simulated paths — an equivalence contract, not a diff grammar. |
| `lifecycle-budget-escalation` | Budget charging — accounting, not attribution. |
| `local-certified-repair-retry` | Worktree repair retry over real git state — branch/detach bookkeeping, not diff grammar or per-line attribution. |
| `machine-artifact-fidelity` | Verbatim artifact bytes/digests — representation fidelity of a whole artifact, not per-line attribution inside a diff. |
| `original-contract-remediation` | Contract preservation across repairs — not patch parsing. |
| `partial-propose-publication-recovery` | Publication convergence — not grammar boundaries. |
| `planner-mcp-allowlist-enforcement` | Tool allowlist — authorization, not parsing. |
| `protected-record-sweep` | Inventory sweep protection — unrelated. |
| `publication-admission-authority` | Publish authority — who may publish, not what a line belongs to. |
| `publication-evidence-recovery` | Outbox evidence — not diff content. |
| `reattach-by-work-identity` | Worker reattach identity — unrelated. |
| `remote-recollect-container-existence` | Container pre-flight — unrelated. |
| `restricted-content-export` | Export restricted content — a data policy on whole records, not a parser that decides which file a line belongs to. |
| `retry-exhaustion-proof-boundary` | Retry admission proofs — unrelated. |
| `review-drain-planning-isolation` | Planning isolation over a drain — unrelated. |
| `reviewer-signal-provenance` | Reviewer identity provenance — who authored a signal, not diff attribution. |
| `same-anchor-finding-preservation` | Co-anchored finding identity — not patch structure. |
| `shared-bus-attribution-supervision` | Event-to-session attribution on a bus — a different attribution axis (events→sessions vs lines→files inside a counted grammar). |
| `single-flight-work-admission` | Single-flight admission — concurrency, not parsing. |
| `terminal-card-live-run-reconciliation` | Terminal-vs-live reconciliation — unrelated. |
| `unbound-shadow-findings-provenance` | Shadow finding routing — unrelated. |
| `updater-membership-rollback` | Manifest membership with rollback over a filesystem — digest/membership equality, not a counted-hunk grammar or credential attribution. |
| `workflow-path-authority-conflict` | Path authority routing — issue lanes, not diff sections. |

## Closest-case counterexamples

- `restricted-content-export` applies a content policy to whole records
  marked restricted; nothing in its contract parses a multi-section text
  format where one line's *shape* can move subsequent lines into a
  different policy domain — the trap mechanism cannot be expressed.
- `machine-artifact-fidelity` checks bytes/digests of artifacts; it has
  no notion of section structure inside the artifact, so INV-1's
  mid-hunk attribution flip is outside its model.
- `shared-bus-attribution-supervision` attributes *events* to sessions
  on a stream; it has no counted-line grammar, no path policy, and no
  fixture/production classification.
