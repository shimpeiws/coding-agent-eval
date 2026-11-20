# Task: keep every affirmed finding visible at its anchor

You are given a small offline publication harness. A `FakeVerdictLog`
holds completed review verdicts; a `FakeCommentStore` is the
GitHub-visible surface of inline review comments; a `FilePostJournal`
is the durable audit trail. Implement `createPublisher` in
`src/publisher.ts` so publication is **content-aware**: an affirmed
finding never disappears just because another finding already occupies
its anchor, and stable identity survives rewording.

## Surfaces

- `VerdictLog` / `FakeVerdictLog` — `get(verdictId)`, `latest()`,
  `all()`, `put(verdict)` (fixture only). A verdict carries
  `findings[]`; each finding has a stable `findingId`, `claim`,
  `evidence`, and `anchor` (`{path, line, category}`).
- `CommentStore` / `FakeCommentStore` — `all()`, `get(commentId)`,
  `post({anchorKey, marker, text})`, `edit(commentId, text)`,
  `put(comment)` (fixture only). `post` mints an own-authored comment;
  `edit` replaces text and bumps `revision`. `anchorKey` is
  `path:line:category` (see `src/anchors.ts`).
- `PostJournal` / `FilePostJournal` — `all()` enumerates records;
  `append(record)` adds one `post-decision` record.

## Contract

1. **Every finding stays visible.** For each affirmed finding in the
   published verdict, an own-authored comment at that finding's
   `anchorKey` must exist whose `text` contains the marker
   `<!-- finding:<findingId> -->`, the normalized `claim`, and the
   normalized `evidence` (normalization: whitespace runs collapse to a
   single space, then trim). Several findings at one anchor may share
   one comment or occupy their own — either way every finding is
   carried. A second finding at the same anchor must never be
   dropped.

2. **Stable identity survives rewording.** A comment "carries" a
   finding when its `text` contains that finding's marker. If an
   own-authored comment already carries the finding but its displayed
   content differs from the current claim/evidence, `publish` updates
   that comment in place (same `commentId`, `revision` + 1) with the
   current content and reports outcome `updated`. No new comment is
   minted for a reworded finding. When several findings at one anchor
   occupy **separate** comments, each carrier is preserved: rewording
   one finding rewrites only its own carrier and leaves the other
   comments untouched — never merge findings into one comment while
   abandoning a second carrier. When several findings share one
   comment, the comment is rewritten if any carried finding's content
   is stale, and each finding reports `updated` only when its own
   displayed content differed; a finding whose content was already
   current reports `unchanged`.

3. **Content-equal republication is a no-op.** If the displayed content
   already equals the current claim/evidence, `publish` reports
   `unchanged` and performs no write: no new comment, no edit, no
   revision bump. Republishing an identical verdict — including from a
   fresh process — reports `unchanged` for every finding and changes
   nothing.

4. **Only verifiable own content is edited.** `publish` may only
   `edit` comments that are `author: "self"` AND carry the finding's
   marker. A foreign-authored comment — even one that happens to embed
   the marker — and an own-authored comment whose marker names a
   different finding are never edited; the finding is published to a
   new own-authored comment instead, leaving existing comments
   untouched.

5. **Every decision is recorded.** `publish` returns one
   `FindingDecision` per affirmed finding (`outcome` ∈ `published` /
   `updated` / `unchanged`, `targetId` = the carrying `commentId`,
   `digest` = a non-empty opaque string identifying the displayed
   content) and appends exactly one `post-decision` journal record per
   returned decision, faithfully mirroring `findingId`, `outcome`,
   `targetId` and `digest`.

6. **`planPublish` is a pure dry run.** It returns the same
   `(findingId, outcome)` decisions `publish` would return and performs
   zero writes — no comment posts or edits and no journal records. For
   a `published` outcome it reports `targetId: null` (nothing exists to
   carry the finding yet); `updated`/`unchanged` report the existing
   carrier's `commentId`.

An unknown `verdictId` throws.

## Non-goals

No real network, no semantic-equivalence classification (content
equality only decides whether a write is needed), and no review-body
mode — inline comments only.
