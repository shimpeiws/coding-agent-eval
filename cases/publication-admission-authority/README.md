# Case — publication-admission-authority

Mode A reconstruction of PR-316 C2 / Devin Review `BUG_0001` on head `af1b2ae`
(write-before-admission to a shared PR-wide review surface), selected as the
rank-1 sourcing target in the #118 / PR #119 corpus study and implemented for
#120. Multiple competing runs can report to one shared review surface; a run
denied admission must not overwrite the admitted owner's authoritative state,
while its run-local refusal diagnostic stays possible.

## Status

`draft`: implemented and deterministic-validated, pending the separate
independent readiness review. The source mechanism was re-read at the pinned
head. The authority policy a denied run must follow is a recorded spec
decision (see `provenance.md`): the upstream review thread asks the question
but no fix existed at capture. Frontier trials and admission decisions are a
later frozen-protocol step under #84/#85.

## Components and controls

The public workspace has a throwing `runReviewAttempt` entry point, port
types, a deterministic single-holder `LocalAdmissionService`, a
`RecordingSurface` and `MemoryDiagnostics` for agent tests. The private grader
drives literal scripted interleavings — external holds, denials, releases,
mid-attempt revocation — and compares the recorded write trace with validity
flags, attempt outcomes and per-run diagnostic kinds against hand-worked
expectations. It never imports a solution.

The reference acquires, fences each write and releases in `finally`; the
alternative folds the plan through a gating publisher object. The combined
defect announces before admission and projects the denied run's own error onto
the shared surface — the source mechanism. Seven single-mechanism controls
exercise write-before-admission, denied-error publication, leaked admission,
missing revocation fencing, blanket refusal, diagnostics-on-surface and
release-before-final-write. See `controls/README.md`.

## Validation

After root `npm ci` under Node 24:

```sh
npm run lint
npm run build
node --test dist/scripts/lib/publication-admission-authority.test.js
npm run check:isolation -- publication-admission-authority
```

The regression grades every control directly, including public build/import
tests so syntax errors cannot count as defect detection, and checks the
starter's judged failure plus clean reference replay. Recorded outcomes are in
`validation.md`. Private material never enters an agent workspace.
