# Provenance — durable-decision-carry-forward

Maintainer-only; never copied to an agent workspace.

- Opaque sources: development incidents recorded as issue/PR numbers
  from two private source repositories: the private development
  repository (#290, #349; fixes merged as PR #292, #350) and the private
  infrastructure repository (#459; fix merged as PR #469). Selected by
  the 2026-11-02 incident discovery for issue #126.
- Reported incident mechanisms: a human `fix` judgment persisted in a
  judgments handoff was never consumed by the next converge generation,
  so the same finding re-halted in an infinite human-judgment loop; a
  fix run that never completed its repair still discharged the durable
  fix judgment, so the follow-up dispatch lost its retry context and the
  decision appeared answered. All predate case construction.
- Construction: #126, 2026-11-03. The subject/finding/decision model,
  the converge run signature, the ports (`findings`, `repair`,
  `decisions`, `wait`), the armed/armed-retry vocabulary, the
  generation scenarios, literal expectations, solutions and tests were
  synthesized for this case.
- Primary access: issue summaries, observed reproductions and merged
  fix PR descriptions were read; no private source bytes, execution
  transcripts or host paths were retrieved. The case does not claim
  independent proof of historical model failure.

## Retained boundary and reconstruction decisions

The retained mechanism is durable human-decision carry-forward: a
recorded decision binds to its finding identity across run and card
generations, suppression decisions apply without being consumed, and a
`fix` decision is discharged only by a completed repair — a
non-completed attempt arms the next generation with durable retry
context instead. The wait contract reconstructs the answerable-question
obligation: a halt asks a human exactly about the unanswered actionable
findings, so decided findings must never reappear in a wait and a run
with nothing unanswered must never record one.

The synchronous port signature collapses the scheduler, card storage and
process boundaries into four ports. The generation semantics are kept
observable through run ids and the shared store rather than any
persistence format — episode-scoped matching, generation loss, and
restart loss are all judged as contract violations, not implementation
details. Meta findings reconstruct the non-actionable records the source
pipeline carried; they are never answerable.

There is no claim this reduced contract is intrinsically difficult for a
frontier model. A solved outcome must remain a solved outcome. Do not
make the task more obscure or adjust its grader to manufacture a
failure.

## Sharing and licence

All scripts, payloads, finding details and expected values are newly
authored synthetic values. No private source bytes, identifiers, paths,
host data or upstream text are included. Code and documentation are
contributed under this repository's MIT licence; lockfiles reuse the
existing pinned public registry toolchain. No third-party task dataset
is copied.

## Outstanding author review

The independent review of source mapping, expert relevance, public
contract fairness and control signatures required by #126 is not
complete. Status stays `draft` until it is; follow-up measurement then
proceeds under #84's frozen protocol.
