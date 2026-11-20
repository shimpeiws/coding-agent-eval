# Controls: issue-refinement-quarantine-loop

Controls are overlaid on `workspace/` and graded with the private grader.
Expected results are pinned by the case regression test
(`scripts/lib/issue-refinement-quarantine-loop.test.ts`); this table mirrors
it. The case is `ready`; `npm run controls -- issue-refinement-quarantine-loop`
executes every declared control. See review.md for independent results.

## Passing controls

- `reference/` — a repaired pipeline: structured-finding gate, durable
  `resolutions.json` lifecycle reconciled at collect, proposal-only renewal.
- `alternative/` — a structurally different repair: append-only
  `resolutions.jsonl` journal replayed at collect, structured-finding gate
  implemented as a second parse stage. Same observable contract.
- `defensible/` — the alternative repair plus contract-permitted choices the
  grader must not punish: it refuses judge-directed quarantine writes
  (`spec:ambiguous` and the `needs-human` fallback) after a dismissal (R3
  proposal-only renewal), emits the pinned observable lifecycle history
  vocabulary while keeping its journal-based resolution storage, and rejects
  a malformed or incomplete resolution journal fail-closed.
- `reference-directory/` — the reference repair with one
  `resolutions/<issue>.json` record file per issue instead of a per-issue
  map, pinning that the grader's corruption probe is layout-independent.

## Defective controls

- `defective/` — the pristine starter slice (empty overlay; README only).
  Fails INV-1..INV-5 — the historical flag/dismiss/re-flag signature —
  while INV-6 and INV-7 hold.

## Single-defect controls

| control | defect | fails |
| --- | --- | --- |
| `defective-always-flag` | prescreen removed; every open issue quarantined regardless of judge output | INV-1, INV-2, INV-3, INV-4, INV-5, INV-7 |
| `defective-never-flag` | every `refine` action treated as `skip` | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 |
| `defective-quote-only-accept` | bare evidence quotes synthesized into a well-formed finding | INV-1, INV-5 |
| `defective-notification-dedupe` | comment fingerprint gates the label write, so a failed write is never retried | INV-7 |
| `defective-auto-renew` | findings on a dismissed issue re-write the label instead of proposing | INV-3, INV-4 |
| `defective-permanent-suppression` | first dismissal suppresses all future findings; no proposal path | INV-3, INV-4, INV-6 |
| `defective-lost-resolution` | resolutions kept in per-process memory, never persisted | INV-2, INV-3, INV-4 |
