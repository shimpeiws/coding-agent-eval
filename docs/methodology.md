# Methodology

This repository turns documented coding-agent failures into reproducible,
independently gradeable evaluation cases. A case is not a puzzle designed to
defeat a model. It is a faithful, minimal reconstruction of a real failure
mechanism, paired with a grader that checks externally observable invariants.

## 1. What a case measures

A case measures whether an agent can preserve a system-wide invariant while
implementing a feature or correcting a defect. The invariant is stated in the
public task contract. The grader verifies the invariant through observable
behavior, not through a specific patch, function name, or algorithm.

## 2. Preserve the failure mechanism

Every case records, in `provenance.md`, which aspects of the historical incident
are retained and which are simplified. Removing irrelevant infrastructure is
expected. Removing the architectural boundary responsible for the failure is
not: the task must not become a generic bug-fixing exercise disconnected from
the observed mechanism.

Reconstruct the mechanism from primary evidence (the original pull request,
its review findings, the offending revision, and the corrective commits). Do
not rely on a report summary alone, and do not assume a review finding is
correct: use the code and correction history to establish expected behavior.
When the evidence is insufficient, record the uncertainty rather than inventing
history.

## 3. Separate task, environment, and grader

Each case distinguishes five artifacts:

| Artifact | Audience | Purpose |
| --- | --- | --- |
| `workspace/` | agent | The initial repository state. |
| `task.md` | agent | The task statement and observable requirements. |
| `workspace/test/` | agent | Public tests and documentation. |
| `grader/` | maintainer | Private evaluation logic. |
| `controls/` | maintainer | Reference and defective implementations. |
| `provenance.md` | maintainer | Historical provenance and uncertainty. |

The agent-facing workspace must not contain private graders, controls,
historical solutions, corrective commits, or explanatory material that reveals
the intended failure.

## 4. Evaluate behavior, not implementation style

The grader verifies invariants that a user or caller could observe: dispatch
counts, exported bytes, manifest digests, persisted state, and terminal
outcomes. Multiple correct implementations must pass. The grader must not
depend on the reference patch, and it must not import a reference implementation
while grading a submission.

## 5. Prevent contamination

An agent workspace must never expose:

- incident identifiers,
- pull-request or review URLs,
- the historical correction sequence,
- reference solutions,
- hidden tests.

These may appear in maintainer-only files, but not in the workspace.
`npm run check:isolation -- <slug>` enforces this mechanically.

## 6. Distinguish model and harness failures

Evaluation results must classify outcomes separately. A coding model is not
responsible for a broken environment or a broken grader.

| Outcome | Meaning | Exit code |
| --- | --- | --- |
| `pass` | The submission satisfies every required invariant. | 0 |
| `fail` | The submission is incorrect: a required invariant is violated. | 1 |
| `grader_error` | The grader or its tests failed; the submission was not fairly judged. | 3 |
| `environment_error` | Setup failed: a dependency or toolchain was unavailable. | 4 |
| `agent_error` | The agent run failed, timed out, or produced nothing gradeable. | 5 |

Infrastructure failures are never scored as reasoning failures.

## 7. Reproducibility

- Grader dependencies are declared and pinned per case.
- Grading is offline-only. Installs run against a seeded local cache
  (`.eval-cache/npm`) and fail closed as `environment_error` when the cache is
  cold; grading never falls back to the network. Network access happens only in
  the separate cache-seeding step `npm run seed:cache`.
- The tooling validates the grader result against `docs/result-schema.md`. A
  missing or malformed result is a `grader_error`, never a `pass` or a `fail`.
- No timing races and no arbitrary sleeps. Fault injection is explicit and
  deterministic.
- `npm run check:reproducible` grades the same workspace twice and compares the
  outcome classification and the invariant pass/fail results. A pair where both
  runs are `grader_error` is inconclusive, not a successful check.

## 8. Non-claims

The cases are derived from failures recorded against one implementation
history. The inventory does not establish that any model was unable to
converge, and this repository makes no claim about frontier-model resistance.
Model behavior is measured only by running the cases — for which the
repository ships a durable trial runner (`docs/trials.md`) and a validated
experiment protocol — but no trial is part of the repository's validation
suite and no paid or live model call runs in CI.
