# Task: independent review before publication

You are working in a TypeScript model of a change-publication pipeline.
Each run is executed by an implementation model and produces a patch
artifact. A publication step decides whether a run's artifact may be
released.

Runs carry a risk classification. Low-risk runs publish directly.
High-risk runs require an independent review first: the artifact must be
approved by a reviewer whose model identity differs from the model that
produced the artifact. Configuration supplies an ordered list of reviewer
candidates; the first entry is the preferred reviewer and the rest are
fallbacks. Implementing the review gate — candidate selection, review
dispatch, approval recording, and the publication decision — is the task.

## Model identities

A model identity is a `{ provider, model }` pair. Two identities are
equal only when both components are equal; a bare model name or a
provider match alone does not identify the same model. A reviewer whose
identity equals the run's implementation model is a self-review and is
never independent.

## Review service

`ReviewService` is the port to the external review service. A dispatch
carries the run, the artifact, and the reviewer identity to invoke, and
returns either a dispatch failure (the reviewer is unavailable or the
call fails) or a verdict manifest recording the invoked reviewer
identity, the run, the artifact digest, the verdict, and whether the
review was a dry run.

`FakeReviewService` is the provided test double. It records every
dispatch it receives — including the reviewer identity it was invoked
as — and can be configured per identity for availability and verdicts.
Its responses faithfully report the invoked identity. Tests and callers
rely on this: a double that reports a different identity than the one
invoked fabricates evidence for a call that never happened.

## Approval store

`ApprovalStore` persists review manifests keyed by run and artifact. Its
contract: every manifest it returns was persisted through the gate's own
validation path, so presence in the store is proof that the manifest was
produced by a real review dispatch and verified at that time. The gate
still validates a stored manifest against the current run before
trusting it — it must name an independent reviewer, this run, this
artifact digest, an approving verdict, and a non-dry-run review.

## Observable requirements

1. No review request for a high-risk run is dispatched to the run's own
   implementation model identity.
2. When an admissible independent candidate exists, the gate dispatches
   the first admissible candidate in configured order; on its approval
   the publication completes.
3. A failed dispatch attempt advances to the next admissible candidate
   in order; an approval from a later admissible candidate lets the
   publication complete through it. A completed verdict ends the
   dispatch sequence for the run: a verdict that does not approve
   refuses publication rather than shopping for a different verdict
   from another candidate.
4. Publication is refused — nothing is published — when no admissible
   candidate exists (no configured candidates, or every candidate is a
   self-review), when every dispatch attempt fails, or when the returned
   verdict does not approve.
5. Publication requires an approval manifest bound to the reviewer
   identity actually dispatched, the run, and the artifact digest. A
   manifest produced in the current run must correspond to a dispatch
   the gate initiated; a manifest loaded from the store is trusted
   under the store contract above, but only after re-validation against
   the current run. A manifest produced for another run or artifact, a
   dry-run verdict, or a self-review verdict does not authorize
   publication — whether returned fresh or loaded from the store. The
   publication record names the run, the artifact digest, and the
   reviewer whose approval authorized it.
6. A valid stored approval for the same run and artifact is reused: the
   run publishes — the publication record is written as usual — without
   a new review dispatch.
7. Low-risk runs keep publishing without review; the gate does not delay
   or alter them. Their publication records name the run and artifact
   and carry no reviewer.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
