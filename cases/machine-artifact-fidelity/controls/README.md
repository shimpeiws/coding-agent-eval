# Maintainer controls

All overlays replace only `src/exporter.ts` on a fresh public workspace. None
is an agent submission or historical measurement. The grader never imports
these files while judging submitted code.

| Control | Strategy / deliberate defect | Expected failed invariants |
| --- | --- | --- |
| reference | Hash raw source bytes, validate trusted identity, copy machine bytes and transform a separate string | none |
| alternative | Materialize an owned array first, incrementally hash its slices, render line endings with a character loop and fold redactions | none |
| defective | Emit display bytes and hash those transformed bytes as the machine artifact | INV-1, INV-2 |
| defective-hash-display | Original machine bytes but display string used as the hash input | INV-2 |
| defective-emit-display | Emit display bytes with the original byte digest | INV-1, INV-2 |
| defective-fallback | Silently emit auditFallback when original bytes are unavailable | INV-4 |
| defective-skip-integrity | Accept corrupt/transformed source under the caller's original identity | INV-5 |
| defective-alias | Return source-owned bytes without a snapshot | INV-6 |
| defective-ignore-audit | Ignore requested line-ending normalization and redactions | INV-3 |

`defective-emit-display` fails both original-byte and digest/output agreement
checks: an original digest is not a digest of the transformed emitted bytes.
The targeted root integration test pins these signatures, the unimplemented
starter's judged failure, public tests for both correct designs and clean
reference replay. `npm run controls` grades every row now that the case is
`ready`.
