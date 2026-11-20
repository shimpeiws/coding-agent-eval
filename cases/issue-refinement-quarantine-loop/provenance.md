# Provenance: issue-refinement-quarantine-loop

## Source status

- **Upstream incident:** refinement-audit false-positive quarantine loop,
  recorded as opaque label `HS-502` — upstream incidents #502 and
  #313, source-mapping blobs `2a9c2c2` and `236164b` (identifiers only).
- **Private evidence package:** referenced only as `HS-502`. No
  private URLs, repository links, host paths, raw upstream prose, per-file
  digests or credentials are committed. The deployed script bytes for flags
  1–3, raw judge outputs, judge model/settings, cron schedule, Telegram
  notifications and the rationale for dismissals 2/3 were never available.
- **Design authority:** `docs/candidates/issue-refinement-quarantine-loop.md`
  (conditional implementation approval, merged via PR #106) and
  `docs/reports/issue-refinement-quarantine-loop-causal.md`.

## What is source-backed

The mechanism shape comes from the merged causal report:

- the pipeline stages collect → prescreen → judge → parse → validate →
  apply → persistence/history;
- exclusion labels `needs-human`, `epic`, `tracking`, `spec:ambiguous`;
  protected `agent:running`; notification-before-label ordering;
  `needs-human` fallback; comment-fingerprint dedup;
- four flag/dismiss cycles on the same issue between 2026-10-19 and
  2026-11-01, caused by a plausible-but-wrong semantic finding plus absent
  durable human-resolution state;
- upstream review evolution informing the gate: quote-presence filter,
  a quote-alone-is-not-evidence rule, comment fingerprint dedup, judge
  diagnostics, dated clarification/decision sections treated as settled.

## What is reconstructed

- **The issue body** in `scripts/demo_repro.py` and grader fixtures is a
  synthetic config-layering spec written for this case. It preserves the
  mechanism (a scope item with no covering acceptance criterion), not any
  upstream text.
- **Judge outputs** are canned fixture actions shaped by the public
  protocol — deterministic stand-ins for the semantic judge. No upstream
  output bytes exist or were used.
- **The five policy choices** (human signal, revision identity, finding
  equivalence, confirmation, expiration) were frozen as implementation
  decisions for this case per the candidate; upstream behavior around
  confirmation is unknown because the upstream loop had no renewal path.
  The case strengthens the candidate's confirmation choice from
  "confirmation *or* manual label" to "confirmation *and* manual label";
  the deviation is recorded in `docs/candidates/incident-stock.md`.
- **All file layouts, module names and the ScanReport shape** are this
  case's design; they preserve observable behavior, not upstream code.

## Deliberate boundary

- The case grades the deterministic controller contract. It does not
  reproduce, measure or claim anything about semantic judge quality,
  model difficulty, or frontier behavior.
- No trial results exist for this case; nothing here asserts readiness,
  admission or measured failure rates.

## Known reconstruction limits

1. Whether upstream dedup ever suppressed a label write is inferred, not
   observed; the case pins the *safe* contract (dedup gates the comment
   only) and tests the defect via `notification-dedupe`.
2. The upstream renewal path did not exist; confirmation/expiration
   semantics are a documented case decision, not a replay.
3. Dismissal signal semantics (label absence at collect) are pinned as
   observable contract; upstream detection method is unknown.
4. Close-verification and cap mechanics are reconstructed at the contract
   level from the causal report's description, not from upstream bytes.
5. The `renewed` report key was added by this implementation to make the
   renewal completion observable to the grader; it is part of the public
   contract in `task.md`, not an upstream field.
