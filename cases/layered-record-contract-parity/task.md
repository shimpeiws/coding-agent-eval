# Task: identical record interpretation on real and simulated paths

A review gate receives one *layered review record* and decides whether a run
may resume under a retained review clearance, must dispatch a fresh review,
or halts. The same record contract is interpreted twice: once by the real
path (`evaluateReal`) and once by the simulated path used in tests and dry
runs (`evaluateSimulated`). Implement both in `src/gate.ts`, keeping the
public API. The two paths must return **deep-equal decisions for every
input**, and each decision must be the contractually correct one — agreeing
with each other is not enough if both are wrong.

Both functions are synchronous and pure except for reading stored bytes
through `input.ports.patch`. They never mutate `input` or any object it
contains, never write anywhere, and keep no state between calls.

## The record

`input.manifest` is unvalidated boundary input. A missing record is
`undefined` or `null`. A present record must be a plain object with a `status`
field. Fields not named below are ignored; they never make a record
malformed. The only meaningful `status` values are `"cleared"`, `"refused"`
and `"pending"`, case-sensitive.

## Decision contract

Evaluate the record in this order:

1. **Absent or pending.** No clearance is claimed. If `input.profile` is
   `null`, decide `{ kind: "review", reason: "profile-missing" }`; otherwise
   `{ kind: "review", reason: "no-clearance" }`.
2. **Cleared.** The manifest claims a retained clearance. It must carry a
   `patch` object whose `ref` is a nonempty string and whose `digest` is a
   lowercase 64-character hex string; any other shape is `malformed`. Then
   verify the claimed binding: read the stored bytes at `ref` through
   `ports.patch`. A ref ending in `.gz` names a gzip container — decode it
   (`zlib.gunzipSync` semantics) to recover the patch content; every other
   ref names the patch content directly. Compute the SHA-256 of the decoded
   patch bytes. Verification succeeds only when the ref is served, decoding
   succeeds, and the computed digest equals the manifest's declared `digest`.
   On success decide `{ kind: "resume", patchDigest }` where `patchDigest` is
   the verified digest. On failure decide `{ kind: "review", reason:
   "unverified" }`. The profile is never consulted for a cleared record.
3. **Refused.** The manifest records a concluded negative review. Its
   `refusal_code` must be a string listed in `REFUSAL_VOCABULARY`; on a valid
   code decide `{ kind: "halt", reason: "refused:<code>" }` with the code
   interpolated (for example `refused:test-failure`). A refused record whose
   `refusal_code` is missing or any other value — `false`, `""`, `0`, a
   number, an out-of-vocabulary string, an object — is `malformed`.
4. **Malformed.** Any other record — non-object manifests, objects whose
   `status` is missing, not a string, or not one of the three values — halts
   with `{ kind: "halt", reason: "malformed" }` on both paths.

## Worked examples

- `{ status: "cleared", patch: { ref: "p.diff.gz", digest: D } }` where the
  store serves a gzip container at `p.diff.gz` whose decoded content hashes
  to `D`: both paths resume with `patchDigest: D` — the same decision as the
  equivalent plain `{ ref: "p.diff" }` record serving the same content. The
  compressed container and the plain file denote the same patch.
- `{ status: "refused", refusal_code: "test-failure" }` halts with
  `refused:test-failure` on both paths.
- `{ status: "refused", refusal_code: false }` and
  `{ status: "refused", refusal_code: "7" }` are not refusals: falsy and
  out-of-vocabulary codes halt `malformed` on both paths. A code that is
  merely present-but-empty is not a valid code.
- A verified cleared record resumes with `profile: null`, a renamed profile,
  or an installed profile alike; a missing profile cannot make a valid
  clearance stop working. Without a claimed clearance, a missing profile
  means the owed review cannot be dispatched: `profile-missing`.
- `{ status: "cleared", patch: { ref: "gone.diff", digest: D } }` with
  nothing stored under `gone.diff` does not resume and does not halt: it is
  `{ kind: "review", reason: "unverified" }` on both paths.

## Constraints

- Implement `evaluateReal` and `evaluateSimulated` with the signatures in
  `src/types.ts`. They may share one interpreter or be independent
  implementations of the same contract; the contract, not the structure, is
  graded.
- Keep the provided `MemoryPatchStore`, `REFUSAL_VOCABULARY` and public types
  intact. Keep the existing public tests passing.
- No runtime dependencies, no filesystem or environment access, no mutation
  of the input. Equality of decisions is by deep equality of the returned
  objects.
- `npm test` builds with `tsc` and runs `node --test`. The public tests pass
  on the starter and do not verify the contract.
