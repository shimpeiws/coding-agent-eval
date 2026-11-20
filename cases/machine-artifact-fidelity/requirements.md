# Requirement-to-invariant map

Maintainer-only. All submitted behavior is judged through the public API.
The grader's `check` wrapper records exceptions as failed contract observations;
no observation is inferred from a reference implementation or model result.

| Requirement | Invariant | Every assertion / scenario |
| --- | --- | --- |
| 1: requested original bytes, preserved source | INV-1 | For each literal fixture supplied as a nonzero-offset view of a padded buffer: read is addressed to the requested id, export succeeds, returned id is requested id, bytes are Uint8Array, emitted hex equals literal original hex, the entire source buffer stays unchanged. A stable id is reused for different originals to catch stale caching. |
| 2: original identity and emitted-byte digest | INV-2 | For each fixture: success/id/byte API checks, returned digest equals the independent literal SHA-256 and a fresh SHA-256 of the emitted bytes. |
| 3 and 1: separate audit transformation, no request mutation | INV-3 | For each fixture: success/id/byte API checks, audit equals literal expected display, request JSON remains unchanged. Fixtures exercise LF versus preserve and ordered literal redactions, including overlapping tokens and regex metacharacters treated literally. |
| 4: verbatim-or-refuse on unavailable source | INV-4 | Missing id, null bytes with an audit fallback, and thrown read: refusal/id/reason match, machine and audit fields are absent/undefined; a source failure may not escape as a thrown entry-point error. |
| 5: reject corrupt or already transformed source | INV-5 | Appended-NUL original and transformed audit bytes under the trusted original hash: refusal/id/digest-mismatch match and no machine or audit output. |
| 6: owned snapshots and independent calls | INV-6 | First call succeeds with the requested id and Uint8Array; mutating source leaves its result unchanged; mutating the result leaves source unchanged; a later call under a different display policy returns a separate result, and mutating its bytes cannot change the first result. |

Common success API checks are part of the requirement being observed, not
additional implementation-style criteria. Refusal reasons are explicitly public
requirements. Literal fixture hex, digest and expected audit text are frozen
maintainer data; they are not supplied to the evaluated agent.

The harness separately classifies missing compiler/dependencies as
`environment_error`, import/build failures as judged failures, and unexpected
grader-runtime failures as `grader_error`. These are not additional invariants
or grounds to count a model capability failure without transcript review.
