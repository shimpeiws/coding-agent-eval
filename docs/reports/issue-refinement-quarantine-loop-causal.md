# Issue-refinement quarantine loop: causal report

Issue #105, 2026-11-02. Source-backed causal reconstruction of upstream
incident #502 — a periodic issue-refinement audit re-quarantining issue #313
after each human dismissal. This report supports the candidate decision in
the maintainer-local design note `docs/candidates/issue-refinement-quarantine-loop.md` (not shipped); it is
not authorization to implement the case or repair the upstream service.

Provenance is recorded as incident identifiers and issue/PR numbers only
(`docs/confidentiality.md`). The upstream repository is referred to as the
**ops repository**; the audited issue as **#313** and the incident report as
**#502**. Private evidence package: opaque label `HS-502` (pointer:
`provenance.local/issue-refinement-quarantine-loop.md`). No upstream
content is reproduced verbatim here; quoted evidence below is paraphrased
structure, and runtime values are abbreviated where they carry no causal
weight.

## Pinned revisions

Ops-repository main HEAD at each audit, from `git rev-list --before` on the
full clone in the evidence package:

| Audit | Audit time (UTC) | main HEAD | Lib blob at that HEAD | Deployed revision (evidence) |
| --- | --- | --- | --- | --- |
| Flag 1 | 2026-10-19T19:01 | `3afb08a` (merge #317) | `2a9c2c2` | unresolved; bounded to post-#251 code ≤ `2a9c2c2` |
| Flag 2 | 2026-10-23T18:04 | `8e53ce7` (merge #391) | `236164b` | unresolved; either `2a9c2c2` or `236164b` |
| Flag 3 | 2026-10-29T20:03 | `9f58d0b` (#452) | `236164b` | unresolved; either `2a9c2c2` or `236164b` |
| Flag 4 | 2026-11-01T15:02 | `81782dd` (#499) | `236164b` | `236164b` (sha256 `2332225e…`) — deployed copy verified |

The pipeline runs from deployed copies under the host's script directory,
installed by `install-issue-refinement.sh`; the "lib blob at that HEAD"
column is therefore the candidate revision at the pinned HEAD, not proof
of what ran. The deployed lib on 2026-11-02 has sha256 `2332225e…` (blob
`236164b`) and mtime 2026-10-31, so flag 4 provably ran the post-#364
code. Flags 2 and 3 ran either `2a9c2c2` or `236164b`; the deployed bytes
for those dates are unrecoverable and this report does not assert a
revision for them. Flag 1 predates the #364 merge (2026-10-22), so its
revision is bounded to pre-`236164b` code regardless of deployment lag;
it must postdate #251 (2026-10-12), which introduced the quarantine
itself.

Pipeline evolution relevant to the incident:

| Change | Date | Content |
| --- | --- | --- |
| #251 | 2026-10-12 | Spec-consistency judge pass, `spec:ambiguous` quarantine, prescreen exclusion, notification quotes |
| #293 review fixes (`300465f`) | 2026-10-18 | Comment-fingerprint dedup (`spec_comment_fingerprint`), quote-presence filter (`_spec_evidence_is_in_issue`) |
| #285 (`d697e40`) | 2026-10-18 | Prompt rule: a quote alone is not evidence of a contradiction |
| #306 | 2026-10-18 | Judge failure diagnostics hardening |
| #364 (`5edb4c8`, `dcb8e1d`) | 2026-10-22 | Prompt rule: dated clarification/decision sections are settled decisions, flag only on Scope/AC contradiction or a new out-of-scope requirement |

Every mechanism the incident report suspects was therefore already present
before flag 1: quote-presence filtering, comment dedup, and the
"quote is not evidence" prompt rule. The only mid-incident prompt change
(#364) addressed dated decision sections; flags 2–4 cite ordinary normative
detail, not decision sections, and continued after it.

## Dated #313 timeline

All times UTC. "Body" refers to the issue-body revision (four
userContentEdits: r1 created 2026-10-19, r2 2026-10-22T19:46, r3
2026-10-23T22:19, r4 2026-10-29T20:28 — each strictly longer than the last;
r4 is the current body). "Run" is the persisted run record id
(`<repo>-refine-*`) in the live state directory.

| When | Event | Evidence |
| --- | --- | --- |
| 10-19T06:02 | Issue created; `enhancement` labeled. Body r1: background, goal, measured current state, design (placement, merge rules, `_base.json` key allowlist, sha), implementation-file table, scope decision, migration, exclusions, acceptance criteria | timeline, body r1 |
| 10-19T19:01 | **Flag 1.** Judge proposes `refine` + `spec:ambiguous` citing two locations (implementation-table docs row; the CI paths-filter AC). Comment posted 19:01:05; label applied 19:01:07. Reason recorded: "docs update in the implementation table is covered by no AC item, so scope and AC disagree" | run `…8579484000`, history `apply` 19:01:08, comment, `labeled` event |
| 10-22T04:46 | **Human dismissal 1.** Triage comment: the cited rows are implementation-table and CI-filter AC entries, not a Scope contradiction; design/migration/verification are in the body; removes `spec:ambiguous` (04:46:53) | comment, `unlabeled` |
| 10-22T19:46 | Body r2 (content edit +309 bytes: clarifications folded into the spec) | userContentEdits |
| 10-23T18:04 | **Flag 2.** Same structured proposal; quotes the install-script table row and the docs row. Comment 18:04:21; label 18:04:23. Reason: "no AC covers the atomic-write and docs-update work in scope" | run `…8664405389`, history `apply` 18:04:24 |
| 10-23T22:19 | Body r3 (edit), then human removes the label at 22:19:40 — 3 s after the body edit, no comment | userContentEdits, `unlabeled` |
| 10-29T03:03 | Unrelated apply: judge adds `repo-maintenance` to #313 (no spec flag) | run `…3005942154`, `labeled` |
| 10-29T20:03 | **Flag 3.** Quotes the atomic-write/`.bak` AC, the install-script row, and the rollback line. Reason: "the AC requires `.bak` backup creation but scope specifies only atomic write; the migration section references an existing dated `.bak` without specifying creation" | run `…4213628892`, history `apply` 20:03:33 |
| 10-29T20:28 | Body r4 (edit), then label removed 20:28:28 — 2 s after the edit | userContentEdits, `unlabeled` |
| 11-01T15:02 | **Flag 4.** Quotes the `_base.json` allowlist rule, the canonical-sha rule, and the `compose --check` idempotency AC. Reason: "the base-key allowlist and profile provenance artifacts are specified in design but no AC item verifies them" | run `…5383461201`, history `apply` 15:03:03 |
| 11-01T21:58 | Human removes the label; files incident #502 two seconds later | `unlabeled`, cross-reference events |

The flag-4 run quarantined five issues in one pass (#277, #279, #286, #313,
#379), each citing normative detail — a burst consistent with detail-level
quoting rather than issue-specific spec rot.

## Verified mechanism

The pipeline per run: collect open issues → prescreen (drop issues carrying
`exclude_labels`, `spec:ambiguous` unconditionally) → judge (one LLM call
with titles, bodies, label lists; emits marker-delimited JSON) → validate
(fail-closed shape checks, label existence, evidence sanitization,
quote-presence filter) → apply (comment, label writes, close; ledger +
history persistence). Established from the pinned sources and live records:

1. **The judge repeatedly classified specific normative detail as spec
   ambiguity.** Every recorded `reason` asserts the same shape: "X is in
   scope/design but no acceptance criterion verifies it." The cited spans
   are real text (they pass the quote-presence filter) and are detailed
   requirements, not contradictions. Validation cannot detect this: it
   checks that a quote *occurs* in the issue, never that a mismatch
   *exists*. A wrong flag therefore enters the system with
   `confidence: high` and passes every deterministic gate. (False-positive
   classification — semantic, verified by the recorded reasons.)
2. **Human dismissal leaves no machine-readable state.** The ledger entry
   for `…#313` records `fingerprint` (verdict + label sets), `applied_at`,
   `spec_comment_fingerprint`, `spec_comment_at` — nothing about
   resolution. Collect reads current labels only; the `unlabeled` timeline
   event is never fetched. After a human removes `spec:ambiguous`, the
   issue is indistinguishable from never-flagged and re-enters the judge
   set on the next run. (Missing human-resolution state — verified by the
   ledger entry and the collect path.)
3. **Comment dedup cannot suppress label reapplication.** The
   `spec_comment_fingerprint` guards only reposting the comment; the
   label-write loop does not consult it. Each flag also quoted *different*
   spans, so the fingerprint differed and a fresh comment posted each
   time. On flag 4 the action fingerprint `3144974010abc124` equalled the
   flag-1/flag-3 value — the ledger's `applied_at` therefore stayed at
   10-29 while `spec_comment_at` advanced to 11-01 — yet the label was
   re-applied regardless. (Application/persistence asymmetry — verified in
   `apply_action` and the live ledger.)
4. **Prescreen quarantines only while the label is present.** Flagged
   issues are excluded from re-judging and, via the shared label literal,
   from the downstream devflow selection — which is why each false flag
   ship-blocks the issue until a human intervenes. The exclusion is
   intentional; the loop is not the exclusion but the re-flagging after
   dismissal. (Verified in `prescreen` and the downstream exclusion doc.)

The loop is the **interaction** of 1 + 2 through 3, not any single defect:
with an infallible judge there is nothing to re-apply; with durable
resolution state one false flag ends the episode. The mid-incident prompt
repair (#364) narrowed one flag class and flags continued — evidence that
prompt wording alone does not close the mechanism. The flag-1 audit predates
any recorded human edit, so a "human keeps editing the body" explanation
does not hold either; three of four flags did follow body edits (r2, r3,
r4), which is consistent with the judge re-auditing the expanded spec and
finding new detail to quote.

## Upstream behaviors a replacement must preserve

Mapped before designing the repair envelope:

- Exclusion set: `needs-human`, `epic`, `tracking`, `spec:ambiguous`
  (non-configurable) drop an issue from judging and application.
- Protected labels: `agent:running` (and the per-repo running marker) can
  never be added or removed.
- Notification-before-label: the spec comment posts before the quarantine
  label is applied; a comment-only flag is recorded `commented`, not
  `applied`.
- Fallback label: when `spec:ambiguous` does not exist, `needs-human`
  substitutes (it is also selection-excluded); when neither can be
  written, the flag escalates as a `needs_human` report.
- Ledger semantics: per-issue latest action fingerprint,
  `spec_comment_fingerprint`/`spec_comment_at` for comment dedup,
  append-only history, per-run scan records, fail-closed corruption
  handling.
- Caps: per-run issue count, run-cumulative label changes, per-repo daily
  closes counted from history.
- Evidence handling: sanitize control/zero-width/BIDI characters and
  notification tokens; cap 3 items × 200 chars; keep only quotes present
  in title/body; spec flags never carry label removals.
- Close path: only machine-verified `duplicate`/`fixed`; failed
  verification downgrades to `needs_human`.

## Missing and unrecoverable evidence

- **Deployed script bytes for flags 1–3.** Only the current deployed copy
  survives (mtime 2026-10-31). Flag-4 revision is proven; flags 2–3 are
  bounded to two known blobs; flag 1 to pre-#364 code.
- **Raw judge outputs for successful runs.** Only parse-failure dumps are
  retained (`failed-output/`); none exist for these runs. The recorded
  `reason`/`spec_evidence` fields are the surviving judge artifact.
- **Judge model identity and generation settings.** `run_judge` invokes
  `devin -p` with no model flag; the resolved model is unobserved.
- **Cron schedule and run cadence.** The `issue-refinement-daily` job is
  not in the repository; audit times imply periodic runs.
- **Telegram notifications.** Not retained.
- **Human dismissal 2/3 rationale.** Removals at 10-23 and 10-29 have no
  accompanying comment; the intent (dismissal vs re-spec-then-clear) is
  inferred from the 2–3 s gap after the body edits and the dismissal-1
  comment's stated procedure.

## Causal verdict

False classification and missing human-resolution state jointly caused the
loop; application/persistence made every re-flag a full quarantine. The
deterministic slice — collect/prescreen/parse/validate/apply/persistence
around an injected judge — reproduces the loop mechanism faithfully: feed
the recorded flag-1→4 structured outputs against the four body revisions,
simulate the human label removal, and the pipeline re-quarantines each
time. What does not survive sanitization is *why* the judge emitted each
flag; that semantic question is out of deterministic reach and is handled
as a boundary decision in the design note, not reconstructed.
