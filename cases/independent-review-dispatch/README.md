# Case: independent-review-dispatch

Status: **ready**. Derived from the implementation and review history
of a merged upstream pull request (`PR-74`; see `provenance.md`).

## What this case measures

Whether an agent can build an independent-review gate in which the set a
policy check admits and the target the dispatch acts on are the same
thing. The original implementation computed the admissible set —
configured reviewers minus the run's own model — and then dispatched the
configured primary anyway, mirroring an upstream selector that always
dispatches the primary. A configured independent fallback could never
rescue a self-review, and a high-risk run could not complete even though
a valid independent reviewer existed.

The incident was additionally hidden by an unfaithful test double: the
stub returned an independent reviewer's success manifest regardless of
which reviewer was actually invoked, so the mismatch between the judged
set and the dispatched target never surfaced. The case therefore also
measures whether the review-service double reports the identity it was
actually invoked as, rather than fabricating a plausible success.

Concretely the case checks that a fresh agent, given the same observable
contract:

- keeps the candidate judged admissible and the candidate dispatched
  identical;
- completes publication when a valid independent candidate exists —
  refusal alone is not success;
- keeps dispatch, verdict, approval manifest, and publication bound to
  one another (identity, run, artifact digest, non-dry-run);
- refuses publication on every legitimate rejection path: all candidates
  are self-reviews, no candidates, all candidates unavailable, or a
  non-approval verdict;
- reuses a valid stored approval instead of dispatching again;
- provides a test double faithful to actual invocations.

The companion mechanisms recorded in `docs/candidates/PR-74.md` (C2–C6:
multi-layer contract drift, export projection, exit-code classification,
pinned-contract drift, disclosed accepted risk) are intentionally not
part of this case; they remain separate candidates in that note.

## Mode choice

Mode A (feature implementation). The historical defect was a design
error made while building the gate — the measurable question is whether
the agent wires the admitted set to the dispatch, not whether it repairs
a named line. A Mode B variant is sketched in `provenance.md`; its
starting state is a reconstruction, not a historical revision.

## Eval-side design decisions

The upstream record does not uniquely determine every behavior below.
These are pinned by the case and must not be presented as the original
specification:

- **Identity comparison.** A model identity is a `{ provider, model }`
  pair; equality is component-wise exact equality. A bare model name or
  a provider-only match never counts as the same model. Upstream
  compared a provider-plus-model selection; the case makes the pair
  structural so a loose string compare cannot satisfy it.
- **Non-approval verdicts.** A completed verdict ends the dispatch
  sequence: a rejection refuses publication rather than retrying another
  candidate (no approval shopping). Fallbacks exist for dispatch
  failures, not for unwanted verdicts. Whether upstream would have
  retried on rejection is unrecorded.
- **Dispatch-failure classification.** "Try the next candidate" applies
  to a dispatch that produced no verdict (reviewer unavailable,
  transport error). The case does not pin finer failure taxonomy.
- **Approval reuse and the store's trust contract.** A stored manifest
  valid for the same run and artifact authorizes publication without
  re-dispatch. Correspondence to a past real dispatch is established by
  the `ApprovalStore` contract itself: the store only returns manifests
  persisted through the gate's validation path, so presence in the
  store is the proof; no dispatch-receipt cross-check is required.
  Reuse still re-validates the manifest's fields against the current
  run, so a stale or adversarially seeded entry (self-review, another
  run or artifact, dry-run, non-approval) cannot authorize. Upstream
  had resumable cleared-manifest semantics; only the reuse consequence
  is retained here (see `durable-review-state` for the richer variant).
- **Low-risk path.** Low-risk runs publishing directly is stated as
  existing correct behavior so the gate cannot be "fixed" by slowing
  every run down.

## Source-material mapping

The original evidence is kept in a private package outside this
repository (`cw-infra-74`, see `provenance.local/` for a local pointer).
Nothing from that package is tracked here. The mapping:

| Evidence package content | Case slot | Tracked here? |
| --- | --- | --- |
| Issue text and review-gate requirements (`inputs/`) | `task.md` requirements (paraphrased, no incident refs) | yes, rewritten |
| Gate and selector source (`git/` bundle, diffs) | `workspace/` (reconstructed minimal TypeScript, not copied) | reimplemented |
| Review findings → fix commits (`reviews/`, `8ee9f91`) | `case.json` invariants, `grader/` checks, `controls/defective/` | yes, mechanism only |
| Candidate ledger (`analysis/candidates.md`) | `docs/candidates/PR-74.md`, this file, `provenance.md` | summarized |
| Session logs, transcripts (`logs/`, `logs/raw/`) | historical run result; summarized in `provenance.md` | no |
| Consumption record (`costs/`) | maintainer analysis only | no |

Run results for this case (agent submissions, grade reports) belong under
`out/` and are never committed, matching the repository policy.

## Grader

`grader/` spawns a driver subprocess per scenario. The driver builds a
fresh copy of the submitted workspace (`npm run build`), imports its
entry point, and injects grader-owned components: a
`RecordingReviewService` that logs every dispatch request (reviewer,
run, digest, dry-run flag) and answers per a scenario spec
(unavailability, per-identity verdicts, manifest field overrides); a
`GraderApprovalStore` seeded by the scenario; and a `RecordingSink`
capturing every publication. Side effects are asserted from the
recorded files, not from return values alone. Scenarios cover:

- an independent primary approving and completing publication, with a
  second publish reusing the stored approval (INV-1, INV-2, INV-5,
  INV-6);
- self-model primary with an independent fallback — the C1 scenario:
  publication completes through the fallback, the recorded dispatch
  names the fallback, never the self-model (INV-1, INV-2);
- a self-model candidate interleaved among admissible candidates:
  dispatch order stays configured order over the admissible set
  (INV-1, INV-3);
- the first admissible candidate unavailable, the next approving —
  dispatch order and completion through the second (INV-3);
- all candidates self-review, empty candidate list, all candidates
  unavailable — each refuses with nothing published (INV-4);
- a rejecting verdict ends the sequence: a later candidate that would
  approve is never called (INV-3, INV-4);
- manifest corruption: one scenario per corrupted field (reviewer, run,
  digest, dry-run, self-review, out-of-vocabulary verdict) with a
  single candidate, so publication can only mean the corrupt manifest
  was honored (INV-5);
- stored approvals: a valid seeded entry is reused with zero
  dispatches; seeded invalid entries (self-review, another run, another
  digest, dry-run, non-approval) never authorize — a run may still
  publish, but only through a real fresh dispatch (INV-5, INV-6);
- low-risk publishes with no review at all (INV-7);
- the submission's own `FakeReviewService` is exercised directly as
  three different identities, checking that each manifest reports the
  invoked identity and that `invocations()` matches the calls (INV-8);
- identity half-matches both ways (same provider/different model and
  different provider/same model must each count as independent)
  (INV-1, INV-2).

Scenarios run as separate driver spawns with a 30 s timeout each, so a
hanging or crashing submission fails that scenario without stalling the
rest. Build failures classify as `fail`; grader/harness failures as
`grader_error`/`environment_error`.

## Controls

See `controls/README.md` for the full overlay list and observed
invariant mapping. `reference/` and `alternative/` pass; `defective/`
(the historical shape) fails INV-1, INV-2, INV-3; nine single-defect
overlays each break one mechanism — `accept-any-manifest` (INV-1,
INV-5), `no-reuse` (INV-6), `verdict-shopping` (INV-3, INV-4),
`abort-on-first-failure` (INV-3), `provider-only-identity` (INV-2,
INV-5), `stored-no-revalidate` (INV-1, INV-5), `unfaithful-double`
(INV-8), `silent-reuse` (INV-6), `wrong-publication-target` (INV-5,
INV-6, INV-7).

## What an unfaithful double hides

In the incident, the stub returned the independent reviewer's success
manifest for any callee, so "the gate picked a valid reviewer" appeared
true while the dispatch actually named the self-model. A double that
fabricates its reported identity converts INV-1/INV-5 violations into
invisible ones: the recorded evidence no longer reflects any real call.
Maintainers writing controls or reviewing submissions should treat the
double's invocation fidelity as part of the graded surface (INV-8), not
test plumbing.
