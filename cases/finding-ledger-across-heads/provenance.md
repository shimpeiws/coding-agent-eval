# Provenance — finding-ledger-across-heads

Maintainer-only. Never copied into an agent workspace.

- Incident: `PR-316` — this case is not drawn from the private incident
  inventory (`F-*`). Its provenance is the review history of the same
  upstream pull request that `publication-evidence-recovery` derives from,
  recorded here as an opaque identifier.
- Primary evidence: pull request #316 (head `af1b2ae502ff0fa9e57e2a98286755785e03728a`,
  merge-base `e9454691ce6386d3e453ef16c4874603633cf17d`), implementing issue
  #210. The `publication-evidence-recovery` provenance records that the
  captured evidence package's candidate ledger (`analysis/candidates.md`)
  holds additional unfixed findings on that head as separate case
  candidates, and that the finding-ledger subsystem — concerns tracked
  across heads, with owned comments resolved or marked outdated — was
  present in the reviewed change and was deliberately dropped from that
  case's simplification ("GitHub, review verdicts, the finding ledger,
  leases, check runs, and head signals are dropped").
- This case is authored for repository issue #65 from that candidate-ledger
  entry: the finding ledger's cross-head tracking is the retained
  mechanism, exercised here on its own.
- No URLs are recorded, because the upstream repository is private and
  this repository may become public. Commit identifiers are opaque; they
  are not resolvable without the private repository.
- The private evidence package (session logs, review snapshots, git
  bundle, candidate ledger) is retained by the maintainer outside this
  repository under the label `cw-316`; see the
  `publication-evidence-recovery` provenance for its description. It is
  not tracked here and must not be copied into this repository.

## Mechanism retained

The upstream ledger tracks review findings as durable concerns while the
reviewed head keeps moving. The retained boundary is the set of decisions
that tracking forces on every head change:

- a concern has an identity independent of the line it was found on;
- an anchor moved by a new head must be relocated to where the comparison
  says the line went, not where it used to be;
- when the comparison itself cannot be produced, the recorded state is
  evidence and must be preserved rather than collapsed to "no findings";
- a resolved concern returning on a later head is a recurrence, not a
  duplicate;
- comments are owned by their author, not by the marker text anyone can
  quote.

Verified from primary evidence:

- The existence and role of the finding-ledger subsystem at head
  `af1b2ae` is recorded in the evidence package and in the
  `publication-evidence-recovery` provenance, which was verified against
  the bundle checkout for that case.
- The candidate-ledger entry naming the ledger's cross-head behavior as a
  separate case candidate was read during the `publication-evidence-recovery`
  provenance pass.

Not verified from primary evidence in this authoring session:

- The specific upstream defect modes for line mapping, comparison-error
  handling, recurrence, and comment ownership. The single-defect controls
  encode the plausible failure modes the retained boundary admits; they
  are eval-side decisions, labeled as such, not replays of a read defect.
- The combined `controls/defective` overlay is a synthetic composition of
  those modes, not a captured revision.

## Simplifications

- GitHub, pull-request threads, review verdicts, and real diffs are
  replaced by a `HeadComparison` port, a review step port, and a comment
  port — all deterministic fakes driven by the grader.
- Head snapshots are in-memory line lists. The unavailable comparison is a
  declared return value, not a simulated outage.
- Comment identity is a recorded comment id plus an author string; no
  moderation or permission model is modeled beyond "the authenticated
  author owns its comments".
- A real finding ledger also stores hashes of head commits; that is
  reduced to the snapshot objects the comparison returns.

## Eval-side design decisions

The upstream record does not uniquely determine these behaviors; the case
pins them and they are labeled here as eval decisions, not as the original
spec:

- Concern identity is `sha256(path, claim, anchor text)`: the claim and
  the anchored content, never the line number.
- `outdated` (anchor line gone) and `resolved` (anchor still maps but the
  review pass no longer reports the concern) are distinct terminal
  outcomes for an entry; a deleted anchor takes precedence.
- An unavailable comparison defers the whole reconciliation — no review
  call and no comment actions — because preserving recorded findings is
  the contract the incident path requires.
- A recurrence arrives as a new active entry with a newly posted comment;
  the resolved or outdated entry stays on record.

## Uncertainty

- As recorded above, the individual defect modes were not re-verified
  against the bundle in this session. If a future pass reads the upstream
  ledger implementation, the control set should be re-checked against the
  observed defects.
- Whether upstream distinguished `outdated` from `resolved` at all is not
  recorded; the case pins the distinction because conflating them is what
  makes a deleted anchor silently become a resolution.

## Mode

Mode A (feature implementation): the workspace presents the ledger types
and ports with `reconcile` unimplemented; the task asks for the cross-head
tracking contract. Chosen over Mode B because the measured judgment is the
design of identity, re-anchoring, and ownership — the same judgment the
original implementation exercised — not the repair of a named defect.

A Mode B variant would hand the agent a synthetic intermediate state in
which the ledger resolves comments by marker match plus one valid finding
("a foreign comment carrying the concern marker is resolved as if owned").
Any Mode B work must label the starting state as synthetic, not historical.
