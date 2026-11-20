# durable-profile-recovery-consumption

Mode A case. A capacity-gated dispatcher launches work items; recovery
items carry a durable approved intent bound to one profile identity.
The submission must consume an approval only when a worker actually
launches — deferral and failed launches must leave it pending.

- `task.md` — the agent-visible contract (approval binding, consumption
  event, deferral, refusal vocabulary, restart semantics).
- `workspace/` — the model, ports, a throwing starter, and public tests.
- `grader/` — the private six-invariant scenario grader.
- `controls/` — a reference solution, an alternative correct
  plan-first design, a combined defective control reproducing the
  incident shape, and single-defect overlays for each targeted failure.
- `provenance.md` — what came from the upstream review and what is
  synthetic.
- `validation.md` — the executed checks and observed control
  signatures.
