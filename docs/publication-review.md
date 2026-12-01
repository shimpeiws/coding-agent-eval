# v0.1.0 publication review

Reviewed on 2026-12-01 for release issue #5.

## Publication decision

The owner confirmed that the results announcement had occurred and requested
publication of this repository and v0.1.0. After being told that historical
pull-request references retain earlier names and provenance descriptions,
the owner explicitly chose to retain that reviewed history and publish this
same repository. No history rewrite or purge is claimed.

This is an exception for the reviewed historical names and provenance
descriptions only. Credentials, customer or personal data, private raw
execution artifacts, and organizer-supplied materials remain excluded.
Future changes must continue to follow the publication boundary.

## Event terms and licenses

Sources checked on 2026-12-01:

- [Official FAQ](https://www.micro1.ai/hackathon/faq), questions 47–49:
  authors retain ownership, license their submissions to micro1 under the
  participation agreement, and may publish their own eval after submission.
- [Participation agreement](https://www.micro1.ai/hackathon/agreement),
  Intellectual Property and Licensing: participants may use, license, and
  publish their own submission, subject to the rules, exclusion of organizer
  materials and third-party confidential information, and no implied endorsement.
- The participant guide was checked as a maintainer-side source; it is not
  included in this distribution.

All repository and standalone package content is covered by the included MIT
license: tooling, tasks, graders, controls, documentation, and recorded
evidence. Runtime dependencies remain separately licensed. This release does
not grant rights to organizer materials, third-party confidential information,
or omitted private inputs, and does not imply organizer endorsement.

## Review scope

The reviewed main snapshot was `b31f1e7851334d9350ad1bee84e096a7496773ea`,
tree `2116f5bfc13b1f423a8a31eef7d9307dca1bc561`.

- The downloaded source snapshot's 2,366 files matched the GitHub tree's
  blob hashes and file modes exactly.
- Inspected the 14 commits reachable from main and 9 additional commits
  reachable from retained pull-request heads: 23 commit snapshots total.
- Compared historical trees against the current tree and inspected all 60
  distinct historical blob versions absent from the current snapshot.
- Checked current tracked text for the reviewed private identifier patterns.
  Historical identifiers and provenance wording remain in prior blobs,
  a commit message, and pull-request diffs, including #7, #11, and #12.
- Inspected all 12 existing issue/PR bodies, 4 top-level comments, and the
  empty inline-comment collection. No reviewed identifier-pattern matches
  were found in those bodies or comments.
- Enumerated all 32 existing Actions runs and their retained artifact
  inventories. Twenty runs retained one `gitleaks-results.sarif` artifact
  each; twelve had no artifacts. Artifact payloads and every historical
  job log were not exhaustively reviewed in this publication pass.
- Only the main branch existed; no tag or release existed at review time.
  Retained pull-request heads were included in the history review.

Identifier screening is not a fresh comprehensive secret audit. Existing
secret-scan and CI runs for the reviewed main snapshot succeeded. The latest
full CI run was on 2026-11-30; the main secret-scan run was on 2026-11-21.
No credentials were identified in the reviewed historical differences.
The accepted historical exception does not claim that old Git objects or
GitHub caches have been removed.

## Checks executed for publication

Executed against the reviewed source snapshot using Node.js 24:

| Check | Observed result |
| --- | --- |
| `npm ci --ignore-scripts` | Installed 7 packages successfully |
| `npm run lint` | Passed |
| `npm run check:submission` | Sharing check passed; 5 tasks, 1,774,908 tree bytes |
| `npm run pack:submission` (twice) | 636 files; 752,324 archive bytes; identical SHA-256 both times |
| Archive integrity | The pack command re-inflated every entry and compared bytes to the staging tree |

Standalone five-task archive SHA-256:

```text
9806ff21642c18dac285058931ac262a572da44785dcdfb594caad93827d6959
```

The full source archive includes all 42 diagnostic cases; the standalone
five-task archive is supporting historical evidence. Release asset checksums
are published in `SHA256SUMS` alongside the assets.

No model calls, frozen-output regrading, repeated controls, or renewed
case-readiness campaign were performed. Recorded outcomes, requested versus
resolved model identities, and historical limitations are preserved.

## Publication completion

Issue #5 and the v0.1.0 release record the actual visibility change, tag,
release URL, and uploaded distribution assets. This review records the
authorization and preparation evidence; it does not substitute for verifying
those final publication actions.
