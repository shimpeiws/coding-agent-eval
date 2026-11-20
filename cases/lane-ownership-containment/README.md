# lane-ownership-containment

Mode A case (status: `ready`, promoted by #222). An offline supervisor over injected ledgers must
keep a generic remediation producer inside its lane: it may select and
decompose only work it owns and can execute, claims bind to the
trusted ownership registry rather than the display assignee, and
already-misdecomposed cards are recovered under scripted races —
claims, operator transfers, run launches, and external unlinks landing
between the supervisor's own operations — with a durable journal that
makes every applied operation attributable.

## Layout

- `task.md` — agent-visible contract (observable requirements only).
- `requirements.md` — invariant/scenario → task clause → assertion map.
- `workspace/` — the agent-visible package: domain types, durable
  JSON-backed fake ledgers (cards+edges, ownership, capabilities,
  runs, events, journal) with race/fault hooks, public tests, and the
  `createLaneSupervisor` stub.
- `grader/` — maintainer-only grader: canonical grader-owned fakes, a
  step driver that runs each scenario as a real process lifetime with
  a logical scheduler for mid-operation injections, and the invariant
  scenarios. Never imports a reference implementation.
- `controls/` — `reference` and `alternative` (structurally different
  correct implementations), the combined `defective`, and eleven
  single-defect overlays; see `controls/README.md` for the signature
  table.
- `provenance.md` — incident provenance, dedup audit, candidate
  comparison, and evidence limits.
- `validation.md` — recorded verification commands and results.

## Invariants

- `INV-1` produce containment (ownership + capability gated select/decompose)
- `INV-2` decomposition output (executable children, edges, no capability leaks)
- `INV-3` claim authority (registry-bound claims, foreign refusals)
- `INV-4` recovery lifecycle (intent/confirmed/outcome, eligibility skips)
- `INV-5` operator transfer preservation (no rewind on stale evidence)
- `INV-6` journal durability and resume (no erasure, no re-attempts, no-op replay)

Status is `ready`: the independent readiness review under #216 found
no blocking findings and the case was promoted by #222.
