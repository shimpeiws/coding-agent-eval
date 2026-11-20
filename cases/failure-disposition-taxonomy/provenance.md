# Provenance — failure-disposition-taxonomy

Maintainer-only; never copied to an agent workspace.

- Opaque sources: development incidents recorded as issue/PR numbers
  from two private source repositories: the private development
  repository (#293, #300, #306, #320; fixes merged as PR #301, #309,
  #321) and the private infrastructure repository (#462, #488, #501).
  Selected by the 2026-11-02 incident discovery for issue #125.
- Reported incident mechanisms: a permanent evidence-collect refusal
  retried forever; an infrastructure-incomplete completed run classified
  as a substantive dead end and re-dispatched identically; a bound-exceeded
  input classified as a generic retryable error with no degraded mode; an
  in-dispatch review deadline classified as provider unavailability; a
  transient environment failure settled terminally; a deterministic stale
  selection left waiting forever. All predate case construction.
- Construction: #125, 2026-11-02. The operation/executor/failure taxonomy,
  disposition vocabulary, degraded-mode rule, retry-context contract,
  scripted scenarios, literal expectations, solutions and tests were
  synthesized for this case.
- Primary access: issue summaries, observed reproductions and merged fix
  PR descriptions were read; no private source bytes, execution transcripts
  or host paths were retrieved. The case does not claim independent proof
  of historical model failure.

## Retained boundary and reconstruction decisions

The retained mechanism is classification-driven disposition in both
directions: permanent-as-retryable (infinite retry, wasted attempts,
waiting forever) and transient/budget-as-terminal (lost recoverable work,
misdiagnosed escalation). The retry-context requirement reconstructs the
"no blind identical replay" obligation — a retried attempt must carry the
previous failure's provenance — and the exhausted disposition reconstructs
bounded escalation with evidence instead of silent terminal or fabricated
success. The degraded mode reconstructs the bound-exceeded incident's
missing partial-coverage path, flagged so it never reads as full success.

The synchronous executor port removes transport, scheduling and process
plumbing. `unrecognized` encodes the conservative default the sources
adopted (bounded retry, then escalate with evidence). The multi-operation
plan keeps per-operation faithfulness observable without prescribing any
classifier structure — a table, a kind envelope, and recursion are all
valid.

There is no claim this reduced contract is intrinsically difficult for a
frontier model. A solved outcome must remain a solved outcome. Do not make
the task more obscure or adjust its grader to manufacture a failure.

## Sharing and licence

All scripts, payloads, failure details and expected values are newly
authored synthetic values. No private source bytes, identifiers, paths,
host data or upstream text are included. Code and documentation are
contributed under this repository's MIT licence; lockfiles reuse the
existing pinned public registry toolchain. No third-party task dataset
is copied.

## Outstanding author review

The independent review of source mapping, expert relevance, public
contract, reference, alternative, defect controls and requirement map is
**pending**. The author must confirm this boundary matches the reported
classification incidents; approval of other candidates does not approve
this one. `case.json` stays `draft`, and no measured trials are eligible
before that gate.
