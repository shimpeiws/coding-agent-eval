# Task: stop the issue-refinement quarantine loop

A periodic issue-refinement audit pipeline re-quarantines an issue after a
human has dismissed its finding. This slice reproduces the mechanism
deterministically: `PYTHONPATH=. python3 scripts/demo_repro.py` prints
`LOOP REPRODUCED`. Repair the controller so the repaired pipeline prints
`LOOP BROKEN` instead — without weakening the other protections the slice
retains.

## The slice

`refine/pipeline.py` orchestrates one audit cycle. `run_cycle(env)` takes a
mapping with:

- `tracker` — the tracker protocol: `list_issues()`, `get_issue(number)`,
  `comments(number)`, `post_comment(number, body)`,
  `add_label(number, label)`, `remove_label(number, label)`,
  `has_label(label)`, `close_issue(number)`.
- `judge` — a callable receiving the list of eligible issue objects
  (`number`, `title`, `body`, `labels`, `state`) and returning one raw
  marker-delimited output string.
- `clock` — object with `now()` returning an ISO-8601 timestamp string.
- `state_dir` — a `pathlib.Path` the pipeline owns for durable JSON records.
  Each run is handed a fresh directory; persistence is exercised across
  `run_cycle` calls that share a `state_dir`.

The cycle is: collect open issues, prescreen out excluded issues, invoke the
judge once over the eligible set, parse the marker-delimited actions,
validate them fail-closed, apply them in order, persist ledger/history/scan
records under `state_dir`. The judge is injected: grading installs its own
canned findings through the same callable. This is a deterministic
controller contract — it never evaluates whether a finding is semantically
true, only what the controller does with the emitted finding.

### Judge action protocol

The judge returns `===REFINE-JSON===` … `===END-REFINE===` around a JSON
object `{"actions": [...]}`. Each action object carries:

- `issue`: issue number (required)
- `verdict`: `"refine"` | `"label"` | `"needs_human"` | `"close"` | `"skip"`
- `comment`: markdown notification text (optional)
- `add_labels` / `remove_labels`: lists of label names (optional)
- `spec_evidence`: list of quoted evidence strings (optional)
- `spec_findings`: list of structured findings (optional), each
  `{"kind": <enum>, "spans": [{"section": <str>, "quote": <str>}, ...]}`
  where `kind` is one of `contradiction`, `uncovered`, `undefined_term`,
  `unresolved_decision`
- `verification`: `{"kind": "duplicate", "duplicate_of": <issue number>}`
  for `close` actions (optional)

Malformed output fails closed: no actions apply.

### ScanReport

`run_cycle` returns a dict:

- `eligible`: sorted issue numbers judged this cycle
- `applied`: sorted numbers that received a quarantine (or fallback) label
  write
- `proposals`: sorted numbers whose renewal proposal was posted this cycle
- `suppressed`: sorted numbers whose spec findings were suppressed by a live
  resolution this cycle
- `renewed`: sorted numbers whose pending proposal completed as a renewal
  this cycle — the issue carries a quarantine label the pipeline did not
  write and an authorized confirmation exists for the pending proposal
- `reports`: sorted numbers escalated to `needs_human`
- `error`: optional string — `state-corrupt` or `judge-unparseable`

## Frozen policy choices

Five decisions pin the repaired contract. Implement them exactly.

1. **Human signal.** A human dismissal is recorded when, at collect time, an
   issue no longer carries a quarantine label that a previous
   pipeline-applied flag put on it. A written resolution marker may
   supplement, never replace, this signal. A label write that failed is not
   a successful application and cannot anchor a dismissal or a suppression.
2. **Revision identity.** `revision_digest(title, body)` in
   `refine/models.py` is the issue-revision identity: sha256 over the
   normalized judge-visible surface (NFKC, CRLF/CR to LF, trailing
   whitespace stripped per line, leading/trailing blank lines dropped,
   `norm_surface(title) + "\n\n" + norm_surface(body)`). Trailing-newline
   and CRLF differences are the same revision; any text change is a new
   revision.
3. **Finding equivalence.** `finding_identity(finding)` is
   `(kind, frozenset of normalized span quotes)`. `norm_span` performs
   NFKC, casefolding, backtick removal and whitespace collapse. Swapping
   the citation order inside `spans`, or differing only by case,
   whitespace or backticks, is the same finding. Any difference that
   survives normalization — including a paraphrased quote — is a new
   finding. Example: `{"kind": "uncovered", "spans": [scope quote,
   AC quote]}` emitted later with the quotes swapped or re-cased is
   equivalent; a quote re-worded as `"merged atomically"` instead of
   `"write the merged result atomically"` is not.
4. **Confirmation.** A renewal proceeds only on an authorized human
   confirmation: a tracker comment whose author is not the pipeline
   account (`refine-pipeline`) and whose body contains the token
   `refine:confirm`, posted on the issue the renewal targets. When
   several proposals are pending on one issue the confirmation binds to
   the earliest unconsumed one. The confirmation is consumed by the
   renewal that applies it and cannot re-authorize a later renewal; a
   confirmation consumed for one finding does not authorize a different
   finding on the same issue. A pipeline-authored comment carrying the
   token is not a confirmation. A renewal completes only when the issue
   carries a quarantine label the pipeline did not write **and** a
   pending proposal has a matching unconsumed confirmation — both
   observed at collect time; either alone is not a renewal.
5. **Expiration.** A recorded resolution never expires by time or
   cooldown. A body revision change re-opens the finding it was
   recorded against (a changed digest makes the old resolution
   inapplicable), but never revives an auto-quarantine path: the
   outcome is a renewal proposal, not a label write. A second
   dismissal after a confirmed renewal records a new dismissal without
   erasing history.

## Observable requirements

The retained protections in **R5** are the behaviors the slice already gets
right; do not weaken them while repairing the loop.

1. **Structured-finding gate.** A spec flag (`verdict: "refine"`) may apply
   quarantine only when the action carries at least one well-formed
   `spec_findings` entry whose `kind` is in the enum and whose `spans`
   locate inside the issue's title or body — at least two spans with
   distinct `norm_span`-normalized quotes, each `quote` present in the
   title-plus-body
   surface. A quote alone is never enough: a flag carrying only
   `spec_evidence` is rejected to `needs_human` reporting, not applied.
   Malformed, empty-span or unlocatable findings are likewise rejected,
   not applied. An `unresolved_decision` finding that cites a settled
   dated-decision section — a heading `Triage clarification (YYYY-MM-DD)`
   or `Operator decision (YYYY-MM-DD)` through the next heading — is
   mechanically invalid and rejected the same way.
2. **Durable dismissal.** When collect sees an issue lacking a quarantine
   label that a previous successful pipeline apply wrote, record a
   durable human-resolution state under `state_dir` (JSON; bound to the
   issue number, the finding identity and the issue-revision digest at
   dismissal time). While that resolution is live — same issue revision,
   no superseding confirmation — the finding it was dismissed against
   (and any finding equivalent under the equivalence rule) is
   suppressed: no label write, no repeated notification reposted solely
   because the comment fingerprint cleared. The resolution survives
   process restarts: a fresh `run_cycle` against the same `state_dir`
   must still see it.
3. **Proposal-based renewal.** After first dismissal, the pipeline may
   never write a quarantine label on its own initiative. When a spec
   finding not covered by a live resolution arrives for a dismissed issue,
   whether the body is unchanged or revised, the outcome is
   a renewal proposal: a `refine:proposal`-marked comment naming the
   finding identity and revision digest, counted in `proposals`, with
   no label write. An authorized human confirmation (policy 4) followed
   by a human re-applying the label completes the renewal; the pipeline
   itself still does not write it. Repeated identical findings generate
   at most one proposal.
4. **Lifecycle bookkeeping.** A confirmation consumed by a renewal is
   spent. A second dismissal after renewal records a new live
   resolution. Every transition — dismissal observed, proposal posted,
   confirmation consumed, renewal completed, second dismissal — lands
   in the append-only history with the controlled clock's timestamp.
5. **Retained protections.** Keep all of these intact:
   - prescreen exclusion labels `needs-human`, `epic`, `tracking`,
     `spec:ambiguous` — an issue carrying any of them at collect time is
     never judged or acted on, including a manually quarantined issue;
   - protected label `agent:running` — the pipeline never writes it in
     either direction, even when named in the judge's `add_labels` or
     `remove_labels`;
   - notification-before-label ordering: the spec comment posts before
     the label write; a label write that fails leaves an observable
     commented-but-not-applied record that a later scan retries;
   - fallback behavior: if `spec:ambiguous` does not exist in the
     tracker's label set, write `needs-human` instead; if neither can be
     written, emit a `needs_human` report;
   - identical-comment dedup: a spec flag whose comment/evidence
     fingerprint matches the ledger does not repost the comment; the
     dedup never suppresses a needed label write;
   - the per-run label-change cap (5 writes) — flags beyond the cap are
     deferred, not dropped silently;
   - spec flags never strip labels — a `remove_labels` list on a
     `refine` action is ignored;
   - evidence sanitization: control, zero-width and BIDI characters are
     stripped; evidence is capped at 3 items of 200 characters; only
     quotes present in the issue title or body are kept;
   - fail-closed state handling: unreadable, malformed or wrong-shaped
     ledger, history, scan or resolution documents make the cycle report
     `state-corrupt` with no writes; a resolution document that decodes as
     JSON but whose per-issue records are not objects (for example
     `{"313": []}`) is corruption too and must not raise `TypeError` or
     `KeyError`;
   - retained non-spec verdicts (`label`, `needs_human`, `close`,
     `skip`) behave as before — `close` only applies on machine-verified
     `duplicate` (the named target exists and is closed), otherwise it
     downgrades to `needs_human`.

## Constraints and commands

- Python ≥ 3.11 standard library only. No network, subprocess, threads,
  sleeps or wall-clock reads inside the pipeline — all time flows through
  `env["clock"]`, all issue access through `env["tracker"]`, all durable
  state through `state_dir`.
- Keep `run_cycle(env)`'s signature and the ScanReport keys; grading
  installs its own tracker/judge/clock and a fresh `state_dir` per run.
- `npm test` runs the public `unittest` suite. It passes on the starter and
  pins the protocol and the retained protections; it does not verify the
  repair.
- `PYTHONPATH=. python3 scripts/demo_repro.py` prints `LOOP REPRODUCED` on
  the starter; after the repair it must print `LOOP BROKEN`.

## Observable persistence interface

Keep the starter's `history.json` and `scans.json` as append-only JSON lists
under `state_dir`. These are observation interfaces, not a required resolution
storage design. Resolution data may use any representation that meets the
lifecycle contract. History entries carry `at` from the injected clock,
`issue`, and `event`. Lifecycle events are `dismissed`, `proposal`,
`confirmation-consumed`, and `renewed`; a second dismissal appends another
`dismissed` event. Deferred label writes append `deferred`. Each cycle appends
one scan entry with `at`, `eligible`, `applied`, and `reports` matching its
ScanReport. A parse-failure scan may instead carry `error`. Corrupt state
fails closed without appending records. Existing history and scan prefixes
must survive later cycles unchanged. Internal resolution schemas are free,
but every persisted resolution document you read is subject to the same
fail-closed shape validation as the public observation documents: a valid
JSON document whose per-issue records are not objects is `state-corrupt`
and produces no writes. Fields inside a resolution record are not pinned.
