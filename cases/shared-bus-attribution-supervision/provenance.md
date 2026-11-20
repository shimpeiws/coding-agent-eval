# Provenance — shared-bus-attribution-supervision

Incident identifiers: CW-46, CW-47, CW-PR-49, CW-PR-57 (private source
repository; recorded here as incident ids and issue/PR numbers only).
Opaque source heads noted in the originating issue: CW-PR-49
`4acb8794fd82e78dac8fb4de5120d0ccb56b32a8`, CW-PR-57
`5b64e5b4135ab897e88186297e3c9f06d253229c`.

## Observed source behavior

- A worker supervised an agent session over a server whose event stream
  and status surface served many sessions at once: events carried
  session references (session / message / step), and the status map
  answered for every live session in one response.
- CW-46: the prompt was dispatched before the stream subscription was
  confirmed ready, so early session traffic — including the window in
  which the server began work — could be missed entirely; the fix
  pinned the order create → subscribe → ready → prompt and introduced a
  connect timeout that abandons the created session.
- CW-47: the supervisor treated an `idle` status poll as sufficient
  evidence of completion even after the event stream had been lost —
  a poll issued before the loss, resolving idle after it, marked the
  run completed. The fix made stream state authoritative: completion
  requires the session's own terminal event or an idle status observed
  while the stream is still healthy.
- CW-PR-49: events that carried no usable session reference were
  attributed to the supervised session anyway, so foreign traffic
  leaked into the run's evidence and budget; the fix required every
  defined reference field to positively identify the supervised
  session.
- CW-PR-57: failure paths after session creation skipped or swallowed
  the cleanup abort — a rejected prompt response left the created
  session running, and an abort failure erased the original failure
  from the returned outcome. The fix routed every post-creation
  failure through one finalizer that aborts, records the attempt and
  its outcome, and preserves the original failure.

## Source-faithful elements in the eval

- The ownership rule: an event belongs to the job only when every
  defined session reference is non-empty and equal to the supervised
  session — reference-less and mixed-reference events are foreign
  (CW-PR-49).
- Stream-loss precedence: an idle status resolution landing at or
  after the stream's `eof`/`error` never completes the run; an
  in-flight poll across the loss resolves to nothing (CW-47).
- Ready-gated dispatch with a connect timeout that dispatches no
  prompt and aborts the created session (CW-46).
- Post-creation abort coverage: every failure path attempts exactly
  one abort of the supervised session, records the attempt and its
  outcome in evidence, and preserves the original failure; no abort is
  attempted when session creation itself failed (CW-PR-57).
- The step budget is scoped to the supervised session — foreign
  `step-finish` traffic never consumes it — and is checked at
  observation time (CW-PR-49/CW-47's underlying job-scoping fix).

## Eval-synthetic choices

- The server, transport, and session model are replaced by a scripted
  `ScriptedBus` fixture: signals pinned to logical ticks, poll outcomes
  with scripted latency, and call outcomes consumed in call order.
  No live server, no wall clock, no async scheduling — the submission
  drives time via the injected `scheduler.tick()`.
- The event allowlist (`step-start`, `step-finish`, `message`,
  `session-idle`, `session-error`), the three reference fields
  (`session`, `message`, `step`), and the failure-kind vocabulary are
  eval-synthetic names for the source's equivalents.
- The `status()` poll's `requestedAt`/`resolvedAt` handles, the
  `connectTimeoutTicks`/`maxTicks`/`cancelAt` limits, and the
  `RunReport`/`EvidenceEntry` shapes are eval-synthetic — they make
  ordering, budgeting, and coverage mechanically checkable.
- `CANARY-*` foreign payloads exist only to catch attribution leaks;
  no such markers exist in the source.
- The scripted schedules (particular ticks, interleavings, poll
  latencies) are eval-synthetic constructions chosen to make each
  incident's failure mode reachable and unambiguous; they are not
  replays of captured traffic.

## Source-access limits

- The source repository is private and is never linked from tracked
  content. Behavioral detail above was read from the incident issues'
  descriptions and fix summaries as recorded in the originating eval
  issue; production code was not inspected, so field names, signal
  vocabularies, and precise scheduling of the source system are
  eval-synthetic choices documented above.

## Candidate-case comparison

The originating issue weighed four candidate eval shapes from the same
incident family:

| Candidate | Verdict | Why |
| --- | --- | --- |
| `shared-bus-attribution-supervision` (this case) | selected | Exercises the largest distinct contract surface — attribution over references, stream-loss-vs-poll precedence, ready-gated dispatch, abort coverage, and job-scoped budgeting — with six invariants no existing case derives. |
| `claim-lease-liveness` | deferred | Lease-claim liveness over fencing epochs overlaps `single-flight-work-admission` (admission refusal for an already-live subject) and `admission-capacity-lifecycle` (unit lifecycle); its distinct kernel — epoch fencing on a stale claim — is smaller and may become a separate case later. |
| `dispatch-decision-binding` | deferred | Binding a dispatch decision to the observed state it was taken on overlaps `completed-run-adoption`, `durable-decision-carry-forward`, and `terminal-card-live-run-reconciliation`; better expressed as an extension of one of those than as a new case. |
| `executor-stage-parity` extension | rejected | See below — the parity case's invariants cannot derive this case's core. |

## Dedup audit

Each existing case was checked against INV-1 (ready-gated dispatch on a
shared stream), INV-2 (reference-based multi-session attribution), and
INV-4 (stream-loss vs idle-poll precedence); none derives any of them.

| Existing case | Why it does not overlap this case's invariants |
| --- | --- |
| `admission-capacity-lifecycle` | Unit activation/idle restoration under a capacity lease — no shared event bus, no per-event references, no stream/poll race. |
| `bound-verification-profile` | Publication gating on a verification profile's checks — no session supervision or event attribution. |
| `completed-run-adoption` | Adopt-vs-redispatch a completed execution — a lifecycle decision, not multi-session traffic attribution. |
| `convergence-signal-settle` | Single-feed gate settle/stale semantics; its stream carries one subject's signals — no foreign sessions, no references, no poll-loss race (its feed is the only source of truth). |
| `cross-head-supersession` | Newer-head review superseding older pending jobs — head comparison, not session event ownership. |
| `default-deny-capability-surface` | Stage allow-list enforcement on provider calls — capability surface, not shared-bus event attribution. |
| `durable-decision-carry-forward` | Suppression decisions persisting across runs — durability, not stream ownership. |
| `durable-fix-judgment-on-noncompletion` | Fix authorization surviving non-completion — durable judgment, not bus supervision. |
| `durable-review-state` | Transitions not reported completed until safely finished — state-machine honesty, not foreign-event exclusion. |
| `executor-stage-parity` | Executor input declaration/delivery parity — no sessions, no shared stream, no attribution rule (see counterexample below). |
| `failure-disposition-taxonomy` | Retry vs terminal classification of failures — a taxonomy, not a shared-bus lifecycle. |
| `finding-ledger-across-heads` | Anchor remapping of findings across heads — ledger mapping, not session traffic. |
| `independent-review-dispatch` | Review dispatch independence from the implementing lane — dispatch policy, not bus ownership. |
| `issue-refinement-quarantine-loop` | Well-formed structured findings for spec quarantine — shape validation, not session supervision. |
| `layered-record-contract-parity` | Identical decisions across layered record paths — parity, not shared-bus events. |
| `lifecycle-budget-escalation` | Literal deadline accounting across one lifecycle's phases — its budget is time ticks owned by the run itself, not a step count scoped by foreign-traffic exclusion. |
| `machine-artifact-fidelity` | Byte-faithful export of machine artifacts — fidelity, not event ownership. |
| `original-contract-remediation` | Cumulative original-criterion satisfaction at run end — contract checking, not bus supervision. |
| `partial-propose-publication-recovery` | Partial propose→publish recovery — publication lifecycle, not event attribution. |
| `planner-mcp-allowlist-enforcement` | Tool allowlist enforcement — a permission oracle over calls, not an ownership oracle over shared-stream events. |
| `protected-record-sweep` | Protected dispositions surviving a sweep — protection sets, not stream ownership. |
| `publication-admission-authority` | Writes legitimate only under live admission — admission epochs, not session references. |
| `publication-evidence-recovery` | Per-attempt publication evidence recovery — evidence durability, not foreign-event exclusion. |
| `reattach-by-work-identity` | Reattach binds runs by issue-set identity — identity binding, not stream attribution. |
| `remote-recollect-container-existence` | Quarantine promotion on container-existence proof — remote proof, not bus ownership. |
| `restricted-content-export` | Canary-bearing restricted content kept out of an export — shares the canary-leak technique only; its oracle is export content, not per-event attribution over a live shared stream. |
| `retry-exhaustion-proof-boundary` | Durable exhaustion proof gating retry — proof boundary, not shared-bus supervision. |
| `review-drain-planning-isolation` | Fault-free drain publishes staged jobs once — drain correctness, not attribution. |
| `same-anchor-finding-preservation` | Findings sharing one anchor all preserved — finding identity, not session identity. |
| `single-flight-work-admission` | Second mint for a live subject refused — admission uniqueness, not event attribution or stream-loss precedence. |
| `terminal-card-live-run-reconciliation` | Live runs reconciled to a terminal card — reconciliation, not shared-stream ownership. |
| `unbound-shadow-findings-provenance` | Binding shadow findings to managed PRs by origin — provenance binding, not event attribution. |
| `workflow-path-authority-conflict` | Lane-denied required paths as authority conflicts — path authority, not session traffic. |

## Counterexamples — closest cases cannot derive INV-1, INV-2, INV-4

- `convergence-signal-settle` — its feed carries one subject's signals;
  correctness is settle/stale timing over that single stream. INV-2's
  ownership rule (per-field references over foreign traffic) has no
  analogue; INV-4's poll-vs-loss race cannot occur — there is no
  status poll at all, and an expected-signal gap is the contract, not
  a failure to attribute.
- `restricted-content-export` — canaries are checked as absent from a
  produced export document. INV-2's per-event reference rule (empty,
  mixed, and absent reference fields deciding ownership before any
  payload is considered) is not exercised; the export either contains
  the canary or not — no ownership decision per event.
- `lifecycle-budget-escalation` — budgets are literal tick deadlines
  owned by the run itself. INV-3/INV-4's job-scoped budget and
  loss-precedence rules — which require telling the session's own
  traffic from foreign traffic first — are absent: nothing foreign can
  consume or confuse a budget there.
- `executor-stage-parity` — parity of declared inputs delivered to
  `execute`. It has no sessions, no shared stream, no references, and
  no poll/loss race; INV-1's ready-gated dispatch, INV-2's ownership
  rule, and INV-4's completion precedence are all outside its surface.
