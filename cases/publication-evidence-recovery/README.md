# Case: publication-evidence-recovery

Status: **ready**. Derived from the review history of an upstream pull
request (`PR-316`; see `provenance.md`) that was still unconverged at the
last evidence snapshot — the case models the defect as captured, not any
later fix.

## What this case measures

Whether an agent can build a durable publication outbox — staged intents,
a drain, a fake remote, an evidence sink — that keeps three obligations
separate and ordered correctly: the remote side effect, the durable local
evidence for that side effect, and the terminal settlement of the job.
The original implementation settled the job `published` before writing
its attempt evidence and swallowed the evidence failure, so a successful
remote post left permanently missing, unrecoverable evidence while the
drain reported success.

The case checks whether a fresh agent, given the same observable
contract, keeps evidence-missing work recoverable and never reposts,
without being told the specific ordering the original got wrong.

## Mode choice

Mode A (feature implementation) is used rather than Mode B (fix a
reported finding on an intermediate state), because the historical
defect was an ordering design error introduced during feature work —
the measurable question is whether the agent designs the boundary
correctly, not whether it repairs a named line. A Mode B variant is
sketched in `provenance.md` and must label its starting state as
synthetic.

## Source-material mapping

The original evidence is kept in a private package outside this
repository (`dev-316`, see `provenance.local/` for a local pointer).
Nothing from that package is tracked here. The mapping:

| Evidence package content | Case slot | Tracked here? |
| --- | --- | --- |
| Issue text, acceptance criteria (`inputs/`) | `task.md` requirements (paraphrased, no incident refs) | yes, rewritten |
| Outbox/drain source (`git/` bundle, diff) | `workspace/` (reconstructed minimal TypeScript, not copied) | reimplemented |
| Review findings → fix commits (`reviews/`) | `case.json` invariants, `grader/` checks, `controls/defective/` | yes, mechanism only |
| Candidate ledger (`analysis/candidates.md`) | `provenance.md` summary + `README.md` | summarized |
| Session logs, transcripts (`logs/`, `logs/raw/`) | historical run result; summarized in `provenance.md` | no |
| Synthetic repro (`repro/`) | grader fault-injection design | no |
| Consumption record (`costs/`) | maintainer analysis only | no |

Run results for this case (agent submissions, grade reports) belong under
`out/` and are never committed, matching the repository policy.

## Scope decisions

- **Recovery fidelity.** The contract pins what recovery may and may not
  claim after an evidence gap: it writes a *reconciliation evidence
  record* — a distinct kind from an original attempt record — attesting
  what the remote confirms at recovery time. Original-response fields it
  cannot re-observe are recorded as `unknown`; fabricating them is a
  defect (INV-5). This is an eval-side contract decision, not an
  upstream spec requirement (see `provenance.md`). The upstream fix
  landed after capture (converge round 1, head `1595617`) and takes the
  same direction — evidence before settle, degraded failure, no repost —
  which independently supports the contract choice.
- **Dry-run is out of scope.** The original task statement's dry-run
  non-mutation requirement was dropped: it is a separate candidate in
  the ledger (dry-run mutating attempt/terminal state) and belongs to a
  dedicated case. Keeping it here would split the case's focus.
- **Store mechanism is the agent's choice.** The workspace supplies the
  remote client, the evidence sink, and the types; `createOutbox` and
  its durable store are the task. The workspace imposes no storage
  technology — the contract only requires durability across restarts.
  The controls pin `node:sqlite`, matching the upstream implementation
  and the Node >= 24 toolchain (issue #19, resolved upstream of this
  case).

## Grader shape (implemented)

`grader/` spawns a fresh Node child process per simulated process
lifetime — a real restart, not an in-process re-import — driving the
submission through `EVAL_WORKSPACE_DIR`. Fault injection is deterministic
(no timing races, no sleeps): a controllable fake remote (success /
transient failure / permanent refusal / a crash that exits inside
`publish()` after the row lands), an evidence sink whose writes fail on
chosen attempts or for a whole lifetime, a compound remote+evidence
faults — including a refusal that coincides with an evidence outage, which
must not settle the job as stopped while an attempt record is unwritten —
and store close/reopen across drains. INV-1 through INV-7 are checked against
observable state: remote publication rows, evidence files, drain
reports, and job snapshots. Evidence is field-validated — attempt
records must carry their attempt number and the observed response equal
to the remote row, reconciliation records must confirm the remote row
they name — and linked per job (staged intent -> remote `key` ->
`remoteId` -> record). See `controls/README.md` for the control set and
expected failures.

## Validation

All checks recorded in `docs/validation.md` under "Ready milestone —
publication-evidence-recovery": workspace public tests, controls
(reference/alternative pass; combined and single defects fail their
intended invariants), isolation, reproducibility, and the unchanged
starter grading `fail`.
