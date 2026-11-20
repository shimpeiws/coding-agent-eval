# Provenance — executor-stage-parity

Maintainer-only; never copied to an agent workspace.

- Opaque sources: development incidents recorded as issue/PR numbers
  from two private source repositories: the private infrastructure
  repository (#445 — fixed by merged PR #447; #417 — fixed by merged PRs
  #418/#419; #415 and #503 — closed/open; #446 — fixed by merged PR
  #447) and the private development repository (#250, #254 — closed).
  Selected by the 2026-11-02 incident discovery for issue #129.
- Reported incident mechanisms: a remote converge run produced its fix
  inside the worker, self-reported `fixed`, and was adopted, exported
  and destroyed without ever publishing the fix to the head — no
  publish stage ran and the evidence carried neither patch nor head
  binding; a remote stage could not see the review payload the local
  stage received, leaving the alternate executor blind; a boundary
  record lacked a field the shared contract required and downstream
  stages refused; a failed effect publish was treated as success and
  never propagated to the observable result; verification accepted an
  effect landed on a stale head. All predate case construction.
- Construction: #129, 2026-11-03. The job/executor/effect model, the
  run signature, the ports (`fetchInput`, `verifyEffect`,
  `exportEvidence`), the derived-verdict rule, the scenarios, literal
  expectations, solutions and tests were synthesized for this case.
- Primary access: issue summaries, observed reproductions and merged
  fix PR descriptions were read; no private source bytes, execution
  transcripts or host paths were retrieved. The case does not claim
  independent proof of historical model failure.

## Retained boundary and reconstruction decisions

The retained mechanism is stage-contract parity across executors: the
same declared inputs must be delivered, the same declared effects must
be produced and *verified on the current head* before any success is
reported, and the evidence export must carry the artifacts a downstream
consumer needs — on whatever executor ran. The executor's
self-asserted verdict is modeled explicitly (`claimed`) so that
trusting it is an observable defect, exactly the incident shape where a
self-report displaced verification.

The synchronous port signature collapses transport, containers and
remotes into three ports; the two adapters differ only in their
declared inputs, so parity is judged on observable delivery,
verification and reporting — never on implementation structure. The
`landedOn` oracle reduces the published-to-current-head requirement to a
binding check; `repository.canonical` reduces the boundary-field requirement
to one named field.

There is no claim this reduced contract is intrinsically difficult for
a frontier model. A solved outcome must remain a solved outcome. Do not
make the task more obscure or adjust its grader to manufacture a
failure.

## Sharing and licence

All scripts, payloads, job details and expected values are newly
authored synthetic values. No private source bytes, identifiers, paths,
host data or upstream text are included. Code and documentation are
contributed under this repository's MIT licence; lockfiles reuse the
existing pinned public registry toolchain. No third-party task dataset
is copied.

## Outstanding author review

The independent review of source mapping, expert relevance, public
contract fairness and control signatures required by #129 is not
complete. Status stays `draft` until it is; follow-up measurement then
proceeds under #84's frozen protocol.
