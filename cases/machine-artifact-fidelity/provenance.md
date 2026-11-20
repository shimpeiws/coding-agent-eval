# Provenance — machine-artifact-fidelity

Maintainer-only; never copied to an agent workspace.

- Opaque source: stock A, F-016, incident #305, as recorded by the #82 incident
  inventory (`docs/candidates/incident-stock.md`), rank-4 reserve.
- Reported incident mechanism: a transformed machine artifact received a
  digest of its already damaged bytes. This predates case construction.
- Construction: #92, 2026-11-01. The entry point, types, source probe interface,
  trusted-hash parameter, display policy, byte fixtures, expected hashes,
  refusal reasons, solutions and tests were synthesized for this case.
- Primary access: only the repository inventory and #92 contract were available
  in this pass. No upstream source revision, raw artifact, execution transcript
  or private review finding was independently retrieved or replayed. The case
  does not claim independent proof of historical model failure.

## Retained boundary and reconstruction decisions

The machine output and human-readable view have separate consumers. Only the
original byte interval belongs to the machine artifact. Its trusted identity
comes from the caller, so hashing transformed bytes cannot silently redefine
what the requested original was. Display normalization and redaction operate
on a separate decoded string; the original digest and machine bytes stay bound.
Unavailable originals refuse instead of using earlier audit text.

Binary content, BOM, empty bytes and source-owned views test that same boundary;
they are synthetic byte-fidelity examples, not additional claimed upstream
incidents. The synchronous API removes transport, authorization, publication
and filesystem plumbing. Snapshot ownership and repeated calls keep the two
consumers independent without imposing one implementation strategy.

There is no claim this reduced contract is intrinsically difficult for a
frontier model. It was ranked below the other reserves in the stock ledger;
expert difficulty and practical fidelity were reviewed independently under
#97 — see the Independent review section below.
A solved outcome must remain a solved outcome. Do not make the task more
obscure or adjust its grader to manufacture a failure.

## Sharing and licence

All included byte sequences are newly authored synthetic values, including
`violet`, `red` and `blue` display tokens. None is a credential or private
artifact. No private source bytes, identifiers, paths, host data or upstream
URLs are included. Code and documentation are contributed under this
repository's MIT licence; lockfiles reuse the existing pinned public registry
toolchain. No third-party task dataset is copied.

## Independent review

The independent review of source mapping, expert relevance, public contract,
reference, alternative, defect controls and requirement map was completed
under #97 on 2026-11-02 and is recorded in `review.md`. The review confirmed
the retained boundary matches the F-016 mechanism as recorded in the #82
stock ledger; primary upstream evidence remained inaccessible, and the human
author's own confirmation is recorded as a residual limit rather than
obtained. `case.json` is `ready`; measured trials remain gated on #84's
separately frozen plan, and readiness presumes no model outcome.
