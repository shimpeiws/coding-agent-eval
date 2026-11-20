# Independent readiness review — 2026-11-02

Review under #97 of the implementation delivered by #92 and merged in #96.
Reviewer: Devin agent run for #97, independent of the #92 implementation
(which was authored by a separate Codex run). This document records the
materials examined, the findings, the source-access limits and the readiness
decision. It is not a model trial and makes no claim about model behavior.

## Materials examined

- `docs/candidates/incident-stock.md` (stock A, F-016, incident #305 entry and
  both promotion-gate sections)
- `task.md`, `requirements.md`, `provenance.md`, `validation.md`,
  `controls/README.md`, `case.json`
- `grader/src/index.ts`, `grader/src/fixtures.ts`, `grader/src/invariants.ts`
- `workspace/` (types, source, throwing starter, public tests)
- `controls/reference`, `controls/alternative` and all seven defect overlays
- `scripts/lib/machine-artifact-fidelity.test.ts` (the regression that grades
  every control, the starter and a clean replay)

## Findings

Contract sufficiency. `task.md` pins an explicit verbatim-or-refuse contract:
original byte interval only, trusted caller-supplied digest, a closed set of
audit transformations (replacement-decoding, line-ending policy, ordered
literal redactions), three refusal reasons, nonzero-offset view boundaries
and owned snapshots. No hidden grading input is required to satisfy it.

Requirement map. Every grader assertion in `judge()` observes a public
requirement: emitted-byte equality and untouched source (1), trusted digest
equality and digest-of-emitted-bytes (2), the exact audit transform plus
caller-request immutability (3), the three refusal paths (4), digest-mismatch
refusal for corrupt or already-transformed bytes (5), and two-directional
snapshot ownership plus cross-call independence (6). `requirements.md` matches
the code one-to-one; no assertion requires an implementation strategy.

Fixtures re-derived. All eight literal hex/SHA-256/audit triples were
recomputed independently of the grader (a separate verifier implementing the
contract transform from `task.md` text only). Every digest and audit string
matches exactly. The fixtures cover binary bytes, invalid UTF-8, BOM,
decomposed Unicode, empty content, whitespace, ordered and overlapping
redaction tokens and regex metacharacters treated literally.

Controls. The reference and the structurally distinct alternative (owned
materialization, incremental hashing, character-loop line endings, folded
redaction) both pass all six invariants and the public tests in fresh staged
workspaces. Each of the six single-defect overlays fails exactly its declared
signature in `controls/README.md`; the combined defect fails INV-1 and INV-2.
The pristine starter builds, imports and fails by judged invariants
(INV-1..INV-6), not by a grader/import/runtime error.

Reproduction. Executed 2026-11-02 in worktree `issue-97-agent` (Node 24).
The deterministic checks below ran on the base commit `a9aa656`; the task,
workspace and grader bytes under review are identical on the promotion
commit (recorded identities, last row). The controls gate and `npm test`
ran on the promotion tree with `status: "ready"` applied:

| Command | Outcome |
| --- | --- |
| `node --test dist/scripts/lib/machine-artifact-fidelity.test.js` | 11/11 subtests pass; exact defect signatures, starter judged failure, clean reference replay reproducible, stage identities unchanged |
| `npm run check:isolation -- machine-artifact-fidelity` | no findings |
| `npm run check:isolation -- machine-artifact-fidelity --dir <prepared>` | no findings |
| Independent fixture re-derivation (scripted, from `task.md` only) | 8/8 digests and audit strings exact |
| Recorded identities (task.md SHA-256, workspace/grader tree digests) | still exact against `validation.md` |

Source fidelity. The accessible sources are the #82 stock ledger and the case
itself; no upstream revision, raw artifact or execution transcript is
available in this pass. The ledger records the mechanism as "a transformed
machine artifact gets a digest of already damaged bytes". The case grades
exactly that boundary: INV-2 binds the digest to the emitted original bytes,
and INV-5 requires refusal rather than reidentification when the stored bytes
are transformed or corrupt. Verified facts, synthetic reconstruction choices
and unavailable primary evidence are already distinguished honestly in
`provenance.md`.

Practical relevance and expert difficulty. Confusing a display
representation with the machine artifact, hashing the wrong input, silently
falling back to an audit view and aliasing a shared buffer are realistic
expert defect classes. The contract is explicit rather than obscure; a
frontier model may solve it, which the case record already anticipates. No
artificial complexity was added or requested.

## Source-access limits

Primary upstream evidence for F-016/incident #305 is private and was not
retrievable in this pass. Fidelity is assessed against the #82 ledger record
and the case's own labeled synthesis only. The human author's confirmation of
source fidelity and relevance — called for by the acceptance criteria — could
not be produced by an agent run; it is recorded here as the review's remaining
limit rather than asserted. The readiness decision below is the reviewer's
independent verdict on the accessible material, and it stands to be reverted
if the maintainer requires their own confirmation before promotion.

## Decision

**Ready.** The review found no contract ambiguity, grader defect, fixture
error, mislabeled defect signature or isolation violation. `case.json` is
promoted to `status: "ready"`, the recorded identities are unchanged, and the
case is handed to #84 for a separately frozen measurement plan. No model
result, frontier failure or hackathon admission is presumed.
