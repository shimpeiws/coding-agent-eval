# Provenance — durable-fix-judgment-on-noncompletion

Maintainer-only; never copied into an agent workspace.

- Source incident: private issue `#349` in the private development
  repository; implementation PR: `#350`. The issue reports a fix judgment discharged
  by a `timed_out` repair that produced no disposition or pushable patch,
  causing the same findings to request human judgment again. It also records
  retry-context loss and non-actionable shadow marker/stale-head payloads
  incorrectly producing waits.
- PR #350's summary and test plan were inspected. The change retains a fix
  judgment until `completed`, persists `fixRunOutcomeContext`, adds scope
  reduction after `deadline_exceeded`, clears context on completion, and
  consumes bot-authored meta-only or stale-head markers without waiting.
- The incident text points to a linked private PR `#480`, but the currently retrievable
  PR #480 is unrelated to this converge defect. Source fidelity therefore
  relies on issue #349 and fix PR #350; this discrepancy is retained as an
  explicit access/source-link limitation.
- Existing sibling coverage: `durable-decision-carry-forward` already
  exercises the core durable decision/context semantics from #349. This case
  adds a narrower observable emphasis on exhausted retry budgets and
  deadline-specific retry guidance. No existing case or historical result is
  changed.
- All subject ids, findings, outcomes, and expected traces in this case are
  synthetic. The grader uses no private repository bytes, live API, provider,
  external service, or credentials. The deadline wording in the public task
  makes the full expected behavior explicit.
- This case was promoted to `ready` under #163 after the independent
  readiness review recorded in `review.md`, and ran in the frozen
  `frontier-24` experiment (six trials: two arms × three repetitions;
  see `docs/frontier-24-batch.md`).

## Source access

Inspected source issue #349, implementation PR #350 metadata and summary,
available diff/acceptance material, and the current existing eval sibling's
task, manifest, provenance, and grader contract. Review-specific history for
the source PR was not available from the connector snapshot at case
construction; no source text has been copied verbatim beyond short field and
status labels.
