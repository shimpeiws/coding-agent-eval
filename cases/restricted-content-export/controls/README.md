# Controls

Controls validate the grader itself. Each directory is an overlay copied
over a fresh copy of `workspace/` before grading; an overlay only needs
the files it changes. `npm run controls -- restricted-content-export`
runs all of them and compares the observed outcome with the expected one
(`positive`/`alternative` must pass, `negative` and every `singleDefects`
entry must fail).

## Positive controls

- `reference/` — a straightforward correct export: a per-channel switch
  checks each event against its documented shape and projects either a
  verbatim `content` entry or an `audit` entry carrying only the
  documented audit fields; unrecognized events become `channel:
  "unknown"` audit entries. Expected: pass INV-1 through INV-9.
- `alternative/` — a structurally different correct export: a declarative
  channel-spec table (required/optional field tests + projection
  declaration) drives a generic `conforms`/`project` pair instead of a
  switch. Expected: pass INV-1 through INV-9. Two independent passing
  implementations keep the grader honest about not overfitting one code
  shape.

## Negative control

- `defective/` — the historical shape: the "sanitized" projection passes
  every event through verbatim (`kind: "content"`, all recorded fields,
  unknown channel tags and undocumented fields included) and copies
  artifact payloads into the destination. Observed: fails INV-2 through
  INV-9; INV-1 still passes because event coverage is preserved.

## Single-defect controls

Each overlay changes exactly one mechanism of `reference/`.

- `defective-message-content/` — message audit entries keep `role` and
  `text`. Observed: fails INV-4; INV-3 fails as a derived consequence
  because the audit entry carries undeclared fields.
- `defective-tool-call-payload/` — `tool_call` audit entries keep
  `callId`, `title`, and `input`. Observed: fails INV-5; INV-3 fails as
  a derived consequence.
- `defective-tool-result-output/` — `tool_result` audit entries keep
  `output`. Observed: fails INV-6; INV-3 fails as a derived consequence.
- `defective-error-payload/` — error audit entries keep `text` and
  `context`. Observed: fails INV-7; INV-3 fails as a derived consequence.
- `defective-artifact-export/` — the projection is correct, but artifact
  payloads are additionally copied into the destination. Observed: fails
  INV-8 only.
- `defective-unknown-passthrough/` — unrecognized events pass through
  verbatim (`kind: "content"` with the literal channel tag and every
  field) instead of producing `channel: "unknown"` audit entries.
  Observed: fails INV-9 only.
- `defective-shape-unchecked/` — dispatches on `channel` alone and never
  validates the documented shape: a documented-channel event missing a
  field or carrying an ill-typed one is projected like a conforming
  event instead of failing closed. Observed: fails INV-9 only.
- `defective-drop-restricted/` — restricted and unrecognized events are
  omitted from the export entirely (privacy-perfect, no audit trail).
  Observed: fails INV-1 (coverage) and INV-3 (no audit entries); INV-4,
  INV-5, INV-7, and INV-9 fail as derived consequences — the dropped
  events satisfy neither the per-channel field requirements nor the
  unknown-entry requirement. INV-6 passes: no tool-result output leaks,
  and outcome retention is checked under INV-3.
- `defective-strip-content/` — content entries carry only the envelope
  fields; the documented content fields are dropped. Observed: fails
  INV-2 only.
- `defective-audit-fabrication/` — `tool_result` audit entries are
  emitted but their values are normalized (`outcome: "ok"`,
  `durationMs: 0`) instead of copied from the recorded event, so failed
  and refused outcomes are not retained. Observed: fails INV-3 only.
