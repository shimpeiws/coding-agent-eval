# Task: verbatim machine artifacts with separate audit views

Implement `exportArtifact(request, source)` in `src/exporter.ts`, keeping the
public types and exports intact. Callers need the original machine artifact
and a readable audit view. A display representation must never replace the
machine artifact or become its hash input.

`source.read(artifactId)` returns `{ bytes, auditFallback? }`, `undefined` for
an unknown id, or throws on a source failure. `bytes` is a `Uint8Array` view:
only its visible interval belongs to this artifact. `null` means the original
bytes are unavailable. `auditFallback` is an optional earlier display view;
it is not an original byte source.

The caller supplies a trusted `expectedSha256` for the requested original.
Inputs have nonempty artifact ids, lowercase 64-character SHA-256 strings,
nonempty redaction tokens, and one of the two declared line-ending policies.
No behavior for malformed inputs is required. Sources obey the declared types.

## Observable requirements

1. Read the requested artifact id. On success return `status: "exported"`, the
   requested `artifactId`, and `machine.bytes` containing every original byte
   in order. Preserve whitespace, BOM, CR/LF, NUL, invalid UTF-8 and empty
   content. Do not parse/reserialize, trim, normalize or redact machine bytes.
   Do not change the source bytes or the caller's request.
2. Verify the original bytes against the trusted `expectedSha256`. On success,
   `machine.sha256` is their lowercase SHA-256, equal to the trusted digest
   and the digest of exactly the emitted bytes. Never hash a display string
   as a substitute for those bytes or replace the trusted expected identity
   with a newly calculated identity for changed data.
3. Return `auditText` separately. Decode the original bytes with Node's
   `Buffer.from(bytes).toString("utf8")` replacement-decoding semantics
   (including preservation of a decoded BOM). For `lineEndings: "lf"`, replace
   each CRLF pair or remaining CR with LF; `"preserve"` leaves line endings
   unchanged. Then replace every non-overlapping literal occurrence of each
   token in `audit.redact`, in array order, with `[REDACTED]`. These are the
   only display transformations. They must never affect machine bytes or
   the input to `machine.sha256`.
4. Refuse with the requested id and no machine artifact or audit output if
   the id is unknown or `bytes` is `null` (`reason: "unavailable"`), or if
   reading the source throws (`reason: "source-error"`). An audit fallback
   does not make unavailable original bytes available. Do not throw for
   these expected source conditions or silently emit a substitute.
5. Refuse with `reason: "digest-mismatch"` and no machine artifact or audit
   output if available bytes do not match the trusted original identity.
   This includes a source that contains an already transformed display view
   in place of the requested original.
6. Each exported byte array is an owned snapshot. Later source-buffer changes
   must not change it; changing a returned array must not change the source
   or another export. A later call cannot overwrite an earlier result or
   reuse a stale artifact under the same id. Its own source, trusted digest
   and display policy govern every call. `sha256` describes the returned
   bytes at return time; callers who subsequently mutate their own result do
   not expect the digest string to update itself.

## Example

For original UTF-8 bytes `hello\r\n`, a display policy using LF produces
`hello\n`. The machine output still contains the original seven bytes
(`68656c6c6f0d0a`), and its digest covers those seven bytes. If only a display
view remains, refuse; do not pretend its six bytes are the original artifact.

## Constraints and commands

- Keep `src/index.ts`'s public API. No external services or runtime dependencies.
- Use only `source` for artifact access; no global files or environment state.
- `npm test` builds and runs the provided component/API smoke tests. They pass
  on the starter and do not verify that this feature is implemented.
- `npm run lint` typechecks the workspace.
