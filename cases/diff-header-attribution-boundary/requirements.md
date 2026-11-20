# Requirements → invariants — diff-header-attribution-boundary

Every normative requirement in `task.md` and the issue maps to at least
one graded invariant.

| Requirement (task.md / issue) | Invariant |
| --- | --- |
| Inside a hunk's declared line budget every line is content; header-looking text never opens a new section or changes attribution (Required behavior: parse file headers only in valid diff structure) | INV-1 |
| Reject credential-bearing changes to production paths (Required behavior) | INV-2 |
| Refusal is atomic: a refused patch writes nothing, even when earlier sections are clean (Required behavior: reject credential-bearing changes) | INV-2, INV-4 |
| Permit fixture paths only under the documented fixture policy (Required behavior) | INV-3 |
| Apply the same attribution rules in capture and verify paths (Required behavior); store failures propagate (Ports contract) | INV-4 |
| Fail safely on malformed or ambiguous patch structure (Required behavior); no partial writes | INV-5 |
| The documented grammar is honored: file/extended headers, `---`/`+++` markers, `/dev/null` create/delete, metadata-only renames, hunk counts, `\` markers, and the real-header boundary between sections (Supported patch grammar) | INV-6 |
| Acceptance: public requirements define patch grammar, fixture eligibility, production-path handling, malformed-input behavior | INV-1..INV-6 via task.md sections |
| Acceptance: grader covers real headers, header-looking added and removed hunk lines, production credentials, valid fixtures, malformed patches, capture/verify parity | INV-1 (added/removed/context header lines), INV-2, INV-3, INV-4, INV-5, INV-6 |
| Acceptance: a correct implementation passes; targeted defective implementations fail for the intended behavior | controls: reference/alternative pass; each singleDefect fails its mapped invariant(s) |
| Acceptance: alternate correct parser designs pass without hidden-only conventions | controls/alternative (two-pass section indexer) |
| Acceptance: provenance records source evidence separately from synthetic fixtures | provenance.md |

## Out of scope

Rejected-patch credential quarantine and retention policy — contested
upstream, explicitly excluded by the issue scope.
