# Case — cross-head-supersession

Mode A reconstruction of PR-316 C3 / Devin Review `BUG_0003` on head `af1b2ae`
(stale pending publication overtaking a newer authoritative review state),
ranked third in the #118 / PR #119 corpus study and implemented for #122.
Delayed side effects created under an older head must not publish once a
newer complete review is authoritative, while a degraded newer review must
not silently erase the previous authoritative findings.

## Status

`draft`: implemented and deterministic-validated, pending the separate
independent readiness review. The source mechanism was re-read at the pinned
head. The complete-versus-degraded authority definition the upstream review
thread asked for is a recorded spec decision (see `provenance.md`). Frontier
trials and admission decisions are a later frozen-protocol step under
#84/#85.

## Components and controls

The public workspace has a throwing `createReviewBoard` entry point, port
types and a `MemorySink` for agent tests. The private grader drives literal
commit/enqueue/drain scripts against a recording sink and compares each
drain's journal and the ordered publish calls against hand-worked
expectations. It never imports a solution.

The reference keeps a commit journal plus a pending queue, resolving the
latest complete review at drain time; the alternative tracks per-head latest
commits in a map and folds the queue through a liveness predicate. The
combined defect publishes all pending work unconditioned. Eight
single-mechanism controls exercise publish-all, blanket-drop, degraded
authority, cross-head finding matching, first-commit authority, lingering
superseded jobs, enqueue-time legitimacy and a shared cross-board queue. See
`controls/README.md`.

## Validation

After root `npm ci` under Node 24:

```sh
npm run lint
npm run build
node --test dist/scripts/lib/cross-head-supersession.test.js
npm run check:isolation -- cross-head-supersession
```

The regression grades every control directly, including public build/import
tests so syntax errors cannot count as defect detection, and checks the
starter's judged failure plus clean reference replay. Recorded outcomes are
in `validation.md`. Private material never enters an agent workspace.
