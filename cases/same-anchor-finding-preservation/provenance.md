# Provenance — same-anchor-finding-preservation

Source incident: private issue `#328` in the private development repository — "review dedupe: distinct findings
at the same anchor are silently dropped — identity is
path+line+category only". Public tracking issue: #148.

## Observed vs eval-synthetic

Observed from the source issue description (the private upstream
repository is not linked here; only the incident identifier is used):

- Legacy publication mode dedupes on `findingKey = path+line+category`:
  `planReviewPost` matches an open prior by anchor and records
  `still_open` without comparing posted text, so a changed claim at the
  same key is skipped and two affirmed findings at one anchor collapse
  to one visible claim.
- Ledger-mode paraphrase matching can carry an existing criterion while
  its published text stays frozen.
- The chosen fix is content-aware update of own-authored review text:
  stable identity, normalized content equality decides write vs no-op,
  no semantic-equivalence inference, only marker/ownership-verified
  comments are edited, outcomes are journaled, dry-run writes nothing.

Eval-synthetic choices:

- Surfaces are durable fakes — a verdict log, an inline-comment store
  and a JSONL journal — not GitHub, SQLite or markdown files.
- "Own-authored" is reduced to an `author` field plus an embedded
  `<!-- finding:<id> -->` marker; upstream marker/ownership verification
  is simplified accordingly.
- Review-body (multi-finding summary) publication is out of scope; the
  case models the inline-comment path only. The anchor-collapse and
  frozen-text mechanisms are identical in both paths; the inline path
  is representative.
- The ledger projection mode is folded into the same carrier/marker
  mechanism rather than a second durable surface.

No live GitHub, credentials, network or model calls are used.
