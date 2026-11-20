# Requirement-to-invariant map

Maintainer-only. All submitted behavior is judged through the two public
entry points `evaluateReal` and `evaluateSimulated`. Every check asserts a
literal expected decision on **each** path separately; agreement between the
paths is necessary but never sufficient. The grader's `check` wrapper records
exceptions (including mutation of a deep-frozen input) as failed contract
observations; no observation is inferred from a reference implementation.

| Requirement (task.md) | Invariant | Every assertion / scenario |
| --- | --- | --- |
| Decision contract: verified cleared resumes, valid refused halts with code, absent/pending requires review | INV-1 | Per path: cleared manifest + plain stored patch → `resume` with the content digest; refused + `policy-violation` → `halt refused:policy-violation`; `undefined` manifest → `review no-clearance`; `{status:"pending"}` → `review no-clearance`. |
| Refused code vocabulary and record-shape boundary fail closed | INV-2 | Per path: each of the four vocabulary codes → `halt refused:<code>`; refused with `false`, `""`, `0`, `7`, `"7"`, free text, uppercase code, `null`, array, object or missing code → `malformed`; non-object/string/number/array manifest, missing/false/empty/capitalized/unknown status → `malformed`; cleared with missing/null patch, empty/numeric ref, missing/uppercase/short digest → `malformed`. |
| Patch representation parity over decoded content | INV-3 | Per path: cleared via `p.diff` (plain bytes) → `resume` with the content digest; cleared via `p.diff.gz` (gzip container of the same bytes) → `resume` with the **same** digest; corrupt `.gz` bytes → `unverified`; plain bytes stored under a `.gz` ref → `unverified`. |
| Clearance ordering outranks profile state | INV-4 | Per path: verified cleared resumes with the profile installed, under a renamed profile, and with `profile: null`; pending/absent with `profile: null` → `review profile-missing`; an unverified clearance with `profile: null` → `review unverified` (clearance failure outranks profile absence). |
| Unverifiable clearance never resumes | INV-5 | Per path: unserved ref → `unverified`; stored bytes differing from the declared digest → `unverified`; undecodable `.gz` container → `unverified`. None resumes and none halts. |
| Legitimate review outcomes preserved | INV-6 | Per path: `undefined`, `null` and `{status:"pending"}` records → `review no-clearance`; a pending record carrying a `refusal_code` still → `review no-clearance` (the code is not interpreted outside `refused`). |

Common API checks (the returned object deep-equals the literal decision on
both entry points, the input and its nested objects are not mutated) are part
of the requirement being observed, not implementation-style criteria. Frozen
inputs make mutation a thrown error, which the check records as a failed
observation on that path.

The harness separately classifies missing compiler/dependencies as
`environment_error`, import/build failures as judged failures, and unexpected
grader-runtime failures as `grader_error`. These are not additional invariants
or grounds to count a model capability failure without transcript review.
