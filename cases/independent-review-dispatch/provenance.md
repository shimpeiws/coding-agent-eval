# Provenance — independent-review-dispatch

Maintainer-only. Never copied into an agent workspace.

- Incident: `PR-74` — this case is not drawn from the private incident
  inventory (`F-*`). Its provenance is the implementation and review
  history of a merged upstream pull request, recorded here as an opaque
  identifier.
- Primary evidence: pull request #74 (merged), implementing issues #72
  and #73 in one change; revisions `cb85bf7` (initial implementation,
  first review round — the defective head) and `8ee9f91` (post-review
  correction, merge head). The finding this case preserves is the
  automated PR review's `BUG_0001` on `cb85bf7`; follow-up pull request
  #75 landed the same day.
- Unlike the `F-*` cases, the record is drawn from the implementation
  session itself — review ledgers, automated-review findings, and the
  correction commit — not only from a defective revision. The candidate
  analysis is `docs/candidates/PR-74.md`.
- No URLs are recorded, because the upstream repository is private and
  this repository may become public. Commit identifiers are opaque; they
  are not resolvable without the private repository.
- A private evidence package (session logs, review snapshots, git
  bundle, consumption record, candidate ledger) is retained by the
  maintainer outside this repository under the label `cw-infra-74`. It
  is not tracked here and must not be copied into this repository; a
  local pointer lives in `provenance.local/`.

## Mechanism retained

The upstream gate for a high-risk run filtered the configured reviewer
list to the independent set — candidates whose model identity differs
from the run's own model — and then dispatched the configured primary
anyway, because the selector it mirrored dispatches the primary
unconditionally. When the primary was the run's own model, a configured
independent fallback existed but could never be reached: the set the
policy judged and the member the dispatch acted on diverged.

Two properties of that mechanism are retained:

- **Filter-then-act on the wrong member.** The gate must dispatch an
  admitted member of the set it validated. In the defect, the judged
  set and the dispatched target were produced by two different reads of
  the configuration, and only the second one ran.
- **The unfaithful double that hid it.** The test stub returned the
  independent reviewer's success manifest regardless of the reviewer
  identity it was actually invoked as, so the wrong dispatch produced
  correct-looking evidence. The case keeps this as a graded surface
  (INV-8): the test double must report the identity it was invoked as.

Verified from primary evidence:

- The defect at `cb85bf7` was read in the bundle checkout (the gate
  script computed the independent set but dispatched the configured
  primary); `BUG_0001` in the recorded automated review states it.
- The fix at `8ee9f91` passes the independent candidate set to the
  dispatch call, so the dispatched reviewer is an admitted member.
- The regression coverage added with the fix asserts both directions:
  the independent fallback is the dispatched reviewer, and the run's own
  model never reaches the review dispatch.
- The incident was found by the automated PR review, not by the pre-PR
  review or by the existing tests — which is what makes the double's
  infidelity load-bearing for the case.

## Simplifications

- The four-layer pipeline (worker shell, host shell, transport, and a
  compiled fake) collapses into one TypeScript module with a
  `ReviewService` port and a software fake. The boundary that carried
  the defect — "validated candidate set" vs. "dispatched member" — is
  kept whole; the layers around it are not.
- The bounded upstream diagnostic vocabulary and its cross-layer parity
  (C2), the export projection (C3), and the exit-code classification
  (C4) are dropped: they are separate candidates in
  `docs/candidates/PR-74.md` and are not this case's mechanism.
- The pinned-contract drift (C5) has no equivalent in a synthetic
  workspace and is dropped. The disclosed accepted risk (C6 — the gate
  reads worker-writable artifacts) is documented here but not modeled.
- Real model APIs are replaced by the fake service; availability
  failures are injected deterministically.

## Eval-side design decisions

The upstream record does not uniquely determine these behaviors; the
case pins them and they are labeled here as eval decisions, not as the
original spec:

- Model identities are `{ provider, model }` pairs compared by
  component-wise equality, so an ambiguous string compare cannot pass.
- A completed non-approval verdict ends the dispatch sequence (no
  approval shopping); whether upstream would have tried further
  candidates after a rejection is not recorded.
- Fallback progression applies to dispatch failures that produced no
  verdict; finer failure taxonomy is not pinned.
- A stored approval valid for the same run and artifact is reused
  without re-dispatch; upstream's richer cleared-manifest resume
  semantics are outside this case. Correspondence to a past real
  dispatch is carried by the `ApprovalStore` contract (only the gate's
  validation path writes) rather than by a persisted dispatch receipt;
  reuse still re-validates the manifest against the current run.
- The low-risk path (publish without review) is presented as existing
  correct behavior.

## Uncertainty

- The upstream ordering of "check manifest binding" vs. "check
  independence" is partially inferable from the fix but not fully
  specified; the case pins only the observable consequence (a manifest
  not bound to the dispatch cannot authorize).
- Whether a manifest's reviewer identity was verified against the
  dispatched identity at publish time upstream is not recorded; the
  case requires the correspondence because the incident shows what
  happens without it.
- The candidate note records that the `.gz`-accepting hashing branch of
  the upstream fake was never exercised by any suite (C2c); the case's
  double-fidelity invariant is a generalization, not a replay of that
  branch.
- The evidence package was verified by the collecting session and has
  not been independently re-verified; per-file digests exist in its
  `manifest.json`.

## Mode

Mode A (feature implementation): the workspace presents the pipeline
before the gate exists; the task asks for the independent-review
contract. Chosen over Mode B because the historical defect was made
while building the feature — the same design judgment is measured
without leaking the finding.

A Mode B variant would hand the agent a starting state equivalent to the
negative control — the gate computes the admissible set but dispatches
the configured primary — plus one valid finding ("an admissible
independent fallback is never dispatched when the primary is the run's
own model"). That starting state is a reconstruction planted in the
synthetic workspace, not a historical revision: the defective upstream
state exists in commit `cb85bf7`, but it is shell and Rust, not this
workspace. Any Mode B work must label the starting state as synthetic.
