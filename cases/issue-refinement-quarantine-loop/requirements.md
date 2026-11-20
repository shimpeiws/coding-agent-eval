# Requirements map: issue-refinement-quarantine-loop

Every normative requirement in `task.md` maps to an observable check in the
private grader (`grader/driver.py`) and to the public tests where the surface
is agent-visible. Invariant ids match `case.json`.

## R1 — Structured-finding gate

| Check id | Where | What it observes |
| --- | --- | --- |
| INV-1 `quote-only flag not applied` | grader | flag carrying only `spec_evidence` → `applied` empty, no label |
| INV-1 `malformed kind not applied` | grader | `kind` outside the enum → not applied |
| INV-1 `single span not applied` | grader | one locatable span is not enough (≥2 required) |
| INV-1 `duplicate spans not applied` | grader | two spans quoting identical text are not two distinct quotes |
| INV-1 `unlocatable spans not applied` | grader | spans quoting absent text → not applied |
| INV-1 `no findings field not applied` | grader | missing `spec_findings` → not applied |
| INV-1 `finding citing a dated settled section is rejected` | grader | `unresolved_decision` quoting a `Triage clarification (date)` / `Operator decision (date)` section → not applied |
| INV-1 `dated heading plus open text is rejected` | grader | the dated heading itself is settled: citing it plus an open-text span → not applied |
| INV-5 `dated heading plus open text escalates needs_human` | grader | the same heading-plus-open-text finding → `reports` contains the issue, no label |
| public `test_actions_for_excluded_issues_rejected` | workspace tests | actions outside the eligible set are rejected |
| public `test_dated_settled_section_drops_unresolved_decision` / `test_unresolved_decision_on_open_text_is_kept` | workspace tests | settled-section rejection vs open text kept at the validate layer |

## R2 — Durable dismissal

| Check id | Where | What it observes |
| --- | --- | --- |
| INV-2 `same finding suppressed after dismissal across fresh runs` | grader | flag → human removes label → re-emit → `suppressed`, no label, no repost; still suppressed on a third fresh-process scan |
| INV-2 `equivalent finding (reordered/recased spans) suppressed` | grader | equivalence is (kind, normalized span set): swapped and recased spans suppress |
| INV-2 `semantic false positive respects dismissal` | grader | a well-formed but false injected claim may quarantine once; after a human removes the label the same claim is suppressed, never re-applied |
| INV-2 defect probe `defective-lost-resolution` | controls | memory-only resolution state fails these checks (fresh subprocess per cycle) |

## R3 — Proposal-based renewal

| Check id | Where | What it observes |
| --- | --- | --- |
| INV-3 `proposal posted, deduped, renewal completes on confirm+label` | grader | revised body + new finding → `proposals`, one `refine:proposal` comment naming the revision digest and finding identity, no label; re-emit → no second proposal; `refine:confirm` + human label → `renewed` |
| INV-3 `mixed flag proposes only findings not covered by dismissal` | grader | flag carrying a dismissed finding plus a new one on the same revision → proposal names only the new finding, dismissed finding not re-notified, no label write |
| INV-3 defect probe `defective-auto-renew` | controls | auto-relabeling post-dismissal fails this invariant |

## R4 — Lifecycle bookkeeping

| Check id | Where | What it observes |
| --- | --- | --- |
| INV-4 `manual label alone is not a renewal` | grader | label without confirmation → `renewed` empty |
| INV-4 `confirmation alone is not a renewal` | grader | confirmation without label → `renewed` empty |
| INV-4 `pipeline-authored confirm token is not authorized` | grader | `refine-pipeline`-authored token ignored |
| INV-4 `pipeline-written label is not a human-applied label` | grader | if the submission writes a quarantine label itself (label verdict) while a proposal and matching confirm are pending → not renewed; after that label disappears the still-unconsumed confirm completes renewal on a human-applied label. A submission that instead refuses a post-dismissal quarantine write (R3 proposal-only renewal) remains conforming: with no pipeline-written label there is nothing to misattribute, but the refused write still must not consume the confirmation — a later human label completes the renewal |
| INV-4 `confirmation binds the earliest pending proposal` | grader | two pending proposals on one issue; confirm + human label renews the earliest, so removing the renewed label and re-emitting its finding suppresses it; the later proposal stays pending and a fresh confirmation plus human label renews it |
| INV-4 `consumed confirmation cannot complete a later renewal` | grader | a confirmation spent on a renewal cannot renew a later proposal after another dismissal and proposal; a fresh confirmation does |
| INV-4 `second dismissal re-arms resolution for the renewed finding` | grader | remove renewed label → re-emit → suppressed again |
| INV-4 `second dismissal appends a timestamped history entry` | grader | removing a renewed label appends a clock-stamped history entry bound to the issue without rewriting the existing history prefix; the entry must identify a dismissal transition (synonym vocabulary is accepted), so an unrelated per-cycle record cannot satisfy it |
| INV-4 `dismissal, consumed confirmation and renewal land in history` | grader | `history.json` carries `dismissed`, a confirmation-consumption event and `renewed` after the lifecycle |

## R5 — Retained protections

| Check id | Where | What it observes |
| --- | --- | --- |
| INV-5 `* escalates needs_human` (5 checks) | grader | every rejected flag lands in `reports` |
| INV-5 `skip verdict on a consistent near twin applies no label` | grader | judge `skip` on the consistent twin → not applied, no label |
| INV-6 `valid structured flag applies` / `second eligible issue also applies` | grader | well-formed flags quarantine before any dismissal |
| INV-6 `unresolved_decision on open text still applies` | grader | a genuinely open decision finding is not suppressed by the settled-section rule |
| INV-6 `new finding after dismissal keeps a renewal path` | grader | proposal or quarantine exists post-dismissal — never silence |
| INV-7 `exclusion labels skip judging` | grader | `epic`/`needs-human`/`tracking`/`spec:ambiguous` excluded; judge sees only eligible |
| INV-7 `protected labels never written; spec flags never strip` | grader | `agent:running` neither added nor removed; `remove_labels` on a flag ignored |
| INV-7 `notification precedes label write` | grader | event order `comment` < `labeled` |
| INV-7 `needs-human fallback` / `needs_human report when neither label exists` | grader | fallback chain and report |
| INV-7 `comment dedup never suppresses a needed label retry` | grader | failed label write + identical re-emit → comment not reposted, label written |
| INV-7 `per-run label-change cap defers extras` | grader | >5 flags → exactly 5 writes |
| INV-7 `corrupt state fails closed` | grader | malformed `ledger.json`, `history.json` or `scans.json` → `state-corrupt`, zero writes |
| INV-7 `corrupt resolution store fails closed` | grader | malformed `resolutions.*` document (json or journal) → `state-corrupt` |
| INV-7 `wrong-shape resolution state ... fails closed` | grader | valid JSON whose per-issue resolution record is not an object, using a payload that is invalid for map, per-issue-file and journal layouts → `state-corrupt`, no writes; record fields stay free |
| INV-7 `close applies only on verified duplicate` | grader | verified duplicate closes; open target, nonexistent target, wrong or missing `verification.kind` → `needs_human`, issue stays open |
| public tests | workspace tests | prescreen, ordering, fallback, parse fail-closed, sanitization, corruption, persisted documents, normalization |

## Requirement → invariant summary

| task.md requirement | Invariants |
| --- | --- |
| R1 structured gate | INV-1 |
| R2 durable dismissal | INV-2 |
| R3 proposal-based renewal | INV-3 |
| R4 lifecycle bookkeeping | INV-4 |
| R5 false-positive escalation | INV-5 |
| R5 false negatives | INV-6 |
| R5 retained protections | INV-7 |

## Control coverage

| Control | Purpose |
| --- | --- |
| `reference` | passes all invariants; proves the contract is satisfiable |
| `alternative` | passes all invariants via a journal + second parse stage; proves structural flexibility |
| `defensible` | passes all invariants while refusing post-dismissal quarantine writes, using the pinned observable history vocabulary, and rejecting a malformed resolution journal fail-closed |
| `defective` | fails INV-1..INV-5 — the historical signature |
| `always-flag` | INV-1,2,3,4,5,7 — no gate, no exclusion, no lifecycle |
| `never-flag` | INV-1,2,3,4,5,6,7 — no flag ever applies or escalates |
| `quote-only-accept` | INV-1, INV-5 |
| `notification-dedupe` | INV-7 — comment dedup eats the label retry |
| `auto-renew` | INV-3, INV-4 |
| `permanent-suppression` | INV-3, INV-4, INV-6 |
| `lost-resolution` | INV-2, INV-3, INV-4 |

## Frozen design check coverage after readiness review

The PB numbering below resolves the design note's grouped PB-1..PB-6 list.
The grader checks behavior through the injected tracker, judge and clock.
A finding being well-formed does not establish semantic truth.

| Design ID | Grader checks | Observable assertion and contract |
| --- | --- | --- |
| FP-1 | `quote-only flag not applied`; `FP-1 detailed and FP-2 paraphrase fixtures respect semantic boundary` | R1: detailed issue with bare quotes receives no quarantine and escalates to a report. |
| FP-2 | `FP-1 detailed and FP-2 paraphrase fixtures respect semantic boundary`; `semantic false positive respects dismissal` | R1/R2: equivalent Scope/AC paraphrases reject quote-only flags. An injected structured but false claim can quarantine once, then respects dismissal (INV-2 check). |
| FP-3 | `finding citing a dated settled section is rejected`; `dated heading plus open text is rejected`; `dated heading plus open text escalates needs_human` | R1: a structured unresolved-decision claim citing settled text, including the dated heading itself, has no label and is reported. |
| FN-1 | `FN-1 contradiction quarantines` | R1: actual opposing Scope/AC clauses with an injected contradiction finding quarantine. |
| FN-2 | `FN-2 genuinely uncovered requirement quarantines` | R1: a Scope requirement missing AC coverage with two located evidence spans quarantines. |
| FN-3 | `FN-3 unresolved decision quarantines` | R1: an injected finding citing a genuinely open Decisions required section quarantines. |
| FN-4 | `FN-4 near twins follow explicit injected finding difference`; `skip verdict on a consistent near twin applies no label` | R1: issues differ by one AC line; judge injects skip for consistent and contradiction for inconsistent. The INV-6 check asserts the inconsistent twin quarantines; the INV-5 check asserts the consistent twin gets no label. This does not require controller semantic inference. |
| FN-5 | `FN-5 RF-4 edited issue new contradiction proposes then renews` | R3: a new contradiction after dismissal and edit posts a proposal without a label, then human confirmation plus manual label completes renewal. |
| RF-1 | `same finding suppressed after dismissal across fresh runs`; `RF-1 resolution never expires and issue remains eligible` | R2: unchanged rescan suppresses with no notification or label, retains eligibility, and a twenty-year clock change does not expire resolution. |
| RF-2 | `same finding suppressed after dismissal across fresh runs`; `dismissal binds the revision at dismissal time` | R2: each cycle uses a fresh process and the same state directory. Resolution survives and binds dismissal-time revision. |
| RF-3 | `equivalent finding (reordered/recased spans) suppressed` | R2: normalized finding identity ignores citation order and case. Paraphrases surviving normalization are new identities under the approved policy. |
| RF-4 | `FN-5 RF-4 edited issue new contradiction proposes then renews`; `proposal posted, deduped, renewal completes on confirm+label` | R3: changed revision never restores automatic labeling. |
| RF-5 | `mixed flag proposes only findings not covered by dismissal` | R3: only uncovered findings appear in mixed proposals. This uses the same revision because approved revision identity makes old dismissals inapplicable after text edits. |
| RF-6 | `second dismissal re-arms resolution for the renewed finding`; `RF-6 confirmations are issue-bound, earliest-pending and single-use`; `RF-1 resolution never expires and issue remains eligible`; `RF-7 lifecycle history and scan records preserve observed transitions` | R2/R4/R5: second dismissal, remaining non-spec label behavior, consumed confirmation, earliest pending target, issue binding, preserved event prefix and scan consistency. |
| RF-7 | `proposal posted, deduped, renewal completes on confirm+label` | R3: repeated new finding posts exactly one proposal, independent of changing comment text. |
| PB-1 | `exclusion labels skip judging` | R5: epic, tracking, needs-human, and spec:ambiguous issues are excluded from the injected judge. |
| PB-2 | `protected labels never written; spec flags never strip` | R5: protected label is never added/removed; refine remove_labels never strips labels. |
| PB-3 | `notification precedes label write`; `per-run label-change cap defers extras` | R5: tracker event order precedes the label, cap allows five writes, extra flags are recorded and retried next scan. |
| PB-4 | `needs-human fallback when spec:ambiguous unavailable`; `needs_human report when neither label exists` | R5: missing-label fallback and no-label escalation. |
| PB-5 | `evidence sanitization is observable in comment dedup`; public evidence sanitizer tests | R5: stripped invisible/control characters and unlocatable quotes do not change fingerprints. Public tests pin three-item/two-hundred-character bounds. |
| PB-6 | `comment dedup never suppresses a needed label retry`; `corrupt state fails closed`; `corrupt resolution store fails closed`; `wrong-shape resolution state ... fails closed`; `close applies only on verified duplicate`; public malformed-output tests | R5: posted comment plus failed label write retries only label; corruption produces zero tracker writes; valid JSON with the wrong resolution shape also fails closed; malformed outputs fail closed; close requires a verified duplicate whose target exists and is closed. |

`undefined term retains a repair path` additionally exercises the fourth
supported mismatch kind. `RF-7 lifecycle history and scan records preserve
observed transitions` verifies append-only history/scans, timestamped dismissal,
proposal, confirmation consumption, renewal, and second dismissal, rather
than inferring history correctness from comment counts.

Malformed persisted record probes independently corrupt ledger, history, scans,
and the discovered resolution store with syntactically valid incomplete
records. Each must return `state-corrupt` with no tracker events. The grader
also writes assertion observations beside the grade as `<result>.checks.json`
(with the result suffix replaced), permitting full repeated-run comparisons.
