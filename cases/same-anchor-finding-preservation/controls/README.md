# Controls — same-anchor-finding-preservation

Each control is a `src/` overlay dropped onto a fresh copy of the
workspace; every staged control receives the public install/build/tests
and then the private behavioral grade. Expected failed-invariant
signatures are exact and enforced by the root regression
(`scripts/lib/same-anchor-finding-preservation.test.ts`).

## Passing controls

- `reference/` — content-aware publication: group findings by anchor,
  render every marker+claim+evidence into the anchor's own-authored
  comment, compare normalized displayed content, update in place on
  drift, strict no-op on equality, ownership-verified edits only.
  Expected: pass all invariants.
- `alternative/` — structurally independent implementation with the
  same contract: single-pass anchor→comment index, per-section
  rendering, FNV fingerprints instead of sha256. Expected: pass all
  invariants.

## Negative controls

- `defective/` — the combined incident shape: dedupe by anchor key
  (first finding wins) plus postedKeys-style skip that treats a
  marker-bearing comment as still open and never refreshes text.
  Expected: fail INV-1, INV-2.
- `defective-anchor-collapse/` — only the anchor dedupe: later findings
  at the same anchor collapse invisibly. Expected: fail INV-1.
- `defective-frozen-text/` — marker present always reports unchanged;
  reworded content never updates the displayed comment. Expected:
  fail INV-2.
- `defective-mint-duplicate/` — a changed finding mints a new comment
  instead of updating the carrier in place. Expected: fail INV-2.
- `defective-foreign-edit/` — carrier lookup matches by marker alone
  and edits foreign-authored comments that embed the marker. Expected:
  fail INV-1, INV-4 — editing the foreign comment both violates the
  ownership rule and leaves the finding without own-authored visible
  text.
- `defective-silent/` — correct publication but writes no journal
  records. Expected: fail INV-5.
- `defective-plan-writes/` — publication itself is correct, but
  `planPublish` appends journal records, so the dry run is not
  side-effect free. Expected: fail INV-5.
- `defective-repost-rewrite/` — republishing an already-published
  verdict rewrites every carrier instead of being a no-op. Expected:
  fail INV-3.

## Journal correspondence regressions (#195)

- `reverse-journal/` — the alternative's anchor index and FNV design,
  appending the same records in reverse decision order. Expected: all
  invariants pass, including clean replay. This is a positive control,
  exercised explicitly by the root case regression while the case stays draft.
- `defective-journal-missing/` — omit the first decision record in each publish call.
- `defective-journal-duplicate/` — substitute the first decision record for later
  records, keeping the total count unchanged; catches record reuse.
- `defective-journal-extra/` — append each record twice.
- `defective-journal-kind/`, `defective-journal-findingId/`,
  `defective-journal-outcome/`, `defective-journal-targetId/`, and
  `defective-journal-digest/` — alter only the named field in the durable
  journal, leaving returned decisions and publication unchanged.

Each new negative overlay changes only the reference publisher's audit
emission. The workspace's FilePostJournal implementation stays unchanged,
so its public component contract is preserved. Expected: **INV-5 alone fails**, with no build,
import, environment or grader errors. They are declared in `case.json` and
run in the draft-aware root regression with a fresh child-test environment; the generic `controls` command
intentionally skips draft cases. Existing controls and signatures remain.

The regression removes inherited `NODE_TEST_CONTEXT` before public tests,
asserts that the journal component test actually ran, and uses an intentional
failing child-test canary to reject a silently skipped nested test runner.
