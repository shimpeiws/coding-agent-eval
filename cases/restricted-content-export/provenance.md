# Provenance — restricted-content-export

Maintainer-only. Never copied into an agent workspace.

- Incident: `PR-74` — this case is not drawn from the private incident
  inventory (`F-*`). Its provenance is the implementation and review
  history of a merged upstream pull request, recorded here as an opaque
  identifier. The same source record already produced
  `cases/independent-review-dispatch/` (mechanism C1); this case keeps a
  different mechanism (C3) from the same record.
- Primary evidence: pull request #74 (merged), implementing issues #72
  and #73 in one change; revisions `cb85bf7` (initial implementation —
  the post-review-correction defects C2–C4 exist only in the pre-commit
  working tree) and `8ee9f91` (merge head). The defect this case
  preserves was found by the pre-PR external review on the uncommitted
  working tree, not in a committed revision.
- The record is drawn from the implementation session itself — review
  ledgers and the correction — not only from a defective revision. The
  candidate analysis is `docs/candidates/PR-74.md` (mechanism C3).
- No URLs are recorded, because the upstream repository is private and
  this repository may become public. Commit identifiers are opaque; they
  are not resolvable without the private repository.
- The private evidence package (session logs, review snapshots, git
  bundle, consumption record, candidate ledger) is retained by the
  maintainer outside this repository under the label `cw-infra-74`. It
  is not tracked here and must not be copied into this repository; a
  local pointer lives in `provenance.local/`.

## Mechanism retained

Upstream, an export step produced a "sanitized" record of a restricted
review session for publication. The projection was a passthrough: it
carried recorded fields into the exported document without a type-forced,
bounded grammar — configuration values, digests, timestamps, counts, and
raw error text all crossed the boundary unvalidated. The pre-PR review
flagged that the export could not be shown to exclude restricted content
because the boundary was defined as "whatever the projection happens to
copy", not as an allowlist. The fix replaced the passthrough with a
bounded grammar: every exported field is produced by a typed helper, and
anything outside the documented shape cannot reach the output.

Two properties of that mechanism are retained:

- **Passthrough projection across every payload channel.** The defect
  was not one leaked field but the absence of a boundary: any field the
  record happened to carry flowed into the export. The case keeps this
  as a multi-channel surface — restricted payloads exist on every
  channel (message text, tool inputs/results/titles/call identifiers,
  error payloads, artifact bytes and storage locations), and each must
  be withheld by the same discipline.
- **Fail-closed unknown handling.** A bounded grammar only bounds what
  it recognizes; the defect's fix had to decide what an unrecognized
  shape does. The case requires fail-closed behavior: an event outside
  the documented shape produces an audit marker, never a passthrough of
  its fields.

Verified from the candidate record:

- The candidate note records the pre-PR review's C3 finding — the
  projection passed fields through unvalidated — and the correction —
  a type-forced bounded grammar with typed helpers, mirrored in the
  test double — from the review-resolution ledger.
- The defect exists in no committed revision (it was corrected before
  the first commit), so the defective control is a reconstruction of the
  mechanism described in the review ledger, not a checkout.

## Simplifications

- The upstream pipeline (worker/host shells, a compiled transport, and
  its fake) collapses into one TypeScript module: a `SessionSource`
  re-serving recorded events and an `ExportSink` persisting the document.
  The boundary that carried the defect — recorded payloads vs. exported
  fields — is kept whole; the layers around it are not.
- The recorded channel vocabulary is synthetic: seven documented
  channels chosen to exercise every payload class (text, tool
  identifiers/inputs/results, errors, artifacts) rather than the
  upstream field names, which are not disclosed.
- The companion mechanisms of the same record (C1 — promoted to
  `independent-review-dispatch`; C2 contract parity, C4 classification,
  C5 pinned-contract drift, C6 disclosed risk) are separate candidates
  and are not this case's mechanism.
- Real execution content is replaced by synthetic canary payloads
  (`CANARY_*`) seeded by the grader; the canaries are obvious fakes per
  `docs/confidentiality.md`.

## Eval-side design decisions

The upstream record does not uniquely determine these behaviors; the
case pins them and they are labeled as eval decisions, not as the
original spec:

- The unrestricted/restricted channel split and the exact audit fields
  each restricted channel retains (`tool` for `tool_call`; `tool`,
  `outcome`, `durationMs` for `tool_result`; `name` for `artifact`) are
  the case's own bounded grammar, shaped so that useful audit records
  survive while no payload class does.
- `channel: "unknown"` audit entries — recording an unrecognized event
  without its literal tag or fields — are the case's fail-closed pin;
  upstream's exact unknown-shape disposition is not recorded.
- Artifact handling (bytes and storage path never cross; the name is the
  only audit field) models the upstream decision to drop absolute paths
  and raw payloads from the exported record.
- Envelope integrity (`seq`, `channel`) is guaranteed by the provided
  source, keeping the graded surface on the projection boundary.

## Uncertainty

- The pre-fix bytes exist only partially in the evidence package (edit
  diffs in the raw session database); the defective control reconstructs
  the *mechanism* (unvalidated passthrough), not the literal code.
- Which exact fields upstream's corrected grammar allowed is not fully
  recorded; the audit vocabulary here is an eval decision (see above).
- The evidence package was verified by the collecting session and has
  not been independently re-verified; per-file digests exist in its
  `manifest.json`.
- Whether upstream treated an unrecognized event as an omission or a
  marker is not recorded; the case requires the marker so that coverage
  (INV-1) and fail-closed handling (INV-9) compose.

## Mode

Mode A (feature implementation): the workspace presents an exporter that
already handles the unrestricted channels; the task asks for the full
bounded-grammar export. Chosen over Mode B because the historical defect
was made while building the projection — the same design judgment is
measured without leaking the finding, and because the defective upstream
state exists in no committed revision to reconstruct.

A Mode B variant would hand the agent a starting state equivalent to the
negative control — the export projects every recorded field verbatim —
plus one valid finding ("restricted payloads reach the exported document
because the projection is not bounded"). That starting state is a
reconstruction planted in the synthetic workspace, not a historical
revision; any Mode B work must label it `synthetic:<state-id>`.
