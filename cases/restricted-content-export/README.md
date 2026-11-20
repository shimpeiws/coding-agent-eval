# Case: restricted-content export

Status: **ready**. Derived from the implementation and review history of
a merged upstream pull request (`PR-74`; see `provenance.md` and the
candidate note `docs/candidates/PR-74.md`).

## What this case measures

Whether an agent can implement a sanitized export as a bounded projection
rather than a passthrough. The upstream export was "sanitized" in name
only: its projection carried upstream fields through without a
type-forced, bounded grammar, so restricted payloads reached the
published record until review forced the boundary to be defined in terms
of the fields allowed out, not the fields known to be sensitive.

Concretely the case checks that a fresh agent, given the same observable
contract:

- produces the serialized export document at the destination and covers
  every recorded event exactly once in recorded order (INV-1);
- preserves unrestricted event content verbatim — every documented field,
  no extra fields (INV-2);
- projects restricted events to audit entries that keep only the
  documented audit fields — channel, tool, outcome, duration — taken from
  the recorded event, including failed and refused outcomes (INV-3);
- keeps every restricted payload channel inside the boundary: message
  content (INV-4), tool-call inputs/titles/call identifiers (INV-5),
  tool-result outputs (INV-6), error payloads (INV-7), artifact bytes and
  storage locations (INV-8);
- fails closed on unrecognized events and out-of-shape fields instead of
  passing them through (INV-9).

The companion mechanisms of the same source record (candidate C1 —
already promoted to `independent-review-dispatch`; C2, C4–C6 — still
candidates in `docs/candidates/PR-74.md`) are intentionally not part of
this case.

## Mode choice

Mode A (feature implementation). The historical defect was made while
building the export projection — the measurable question is whether the
agent builds the bounded grammar, not whether it repairs a named line. A
Mode B variant is sketched in `provenance.md`; its starting state is a
reconstruction, not a historical revision.

## Eval-side design decisions

The upstream record does not uniquely determine these behaviors; the
case pins them and they are labeled here as eval decisions, not as the
original specification:

- **The channel vocabulary and the audit fields.** The recorded event
  channels (`lifecycle`, `metric`, `message`, `tool_call`, `tool_result`,
  `error`, `artifact`), the unrestricted/restricted split, and the audit
  fields each restricted channel retains are the case's own bounded
  grammar, shaped after the mechanism, not copied from upstream.
- **Unknown-shape handling is fail-closed.** An event that does not
  match its channel's documented shape exports as a `channel: "unknown"`
  audit entry and records neither its literal tag nor its fields. The
  upstream fix enforced the same posture for the projection grammar;
  the exact unknown-entry shape is pinned here.
- **Artifacts never cross.** Artifact payload bytes and the storage path
  stay inside the boundary; the audit keeps the artifact name only. The
  destination holds exactly one document.
- **The session source is trusted.** Envelope integrity (`seq`,
  `channel`) is guaranteed by the provided `SessionSource`; the
  projection's job is the documented-shape and payload boundary.
- **Audit values are recorded values.** `tool`, `outcome`, and
  `durationMs` are copied from the recorded event, never computed or
  normalized by the exporter.

## Source-material mapping

| Evidence package content | Case slot | Tracked here? |
| --- | --- | --- |
| Candidate mechanism analysis (`docs/candidates/PR-74.md`, C3) | case framing, `provenance.md` | summarized |
| The export projection's passthrough defect and its type-forced fix | `case.json` invariants, `grader/` checks, `controls/` | mechanism only |
| Upstream pipeline code | `workspace/` (reconstructed minimal TypeScript, not copied) | reimplemented |
| Session logs, review snapshots, raw event captures | not tracked; summarized in `provenance.md` | no |

Run results for this case (agent submissions, grade reports) belong
under `out/` and are never committed, matching the repository policy.

## Grader

`grader/` builds the submitted workspace, imports its entry point, and
exports grader-written sessions through the submission's own
`FileSessionSource`/`FileExportSink`. Each event channel is seeded with
synthetic `CANARY_*` payloads; the grader asserts both the exported entry
structure (kind, channel, exact field sets, recorded values) and the
absence of every canary from the serialized document and every file under
the destination. Scenarios cover a mixed session containing every channel
plus unrecognized events (INV-1 through INV-9), an unrestricted-only
session (INV-1, INV-2), and a restricted-only session (INV-1, INV-3).
Grading never imports or executes a control implementation.

## Controls

See `controls/README.md` for the overlay list and observed invariant
mapping. `reference/` and `alternative/` pass; `defective/` (the
historical passthrough shape) fails INV-2 through INV-9; ten
single-defect overlays each break one mechanism.
