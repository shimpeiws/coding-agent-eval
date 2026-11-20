# Provenance — reattach-by-work-identity

Incident identifier: HS-507 (private source repository; recorded here as
an incident id and public issue/PR numbers only). Discovery context:
parent discussion HS-144.

## Observed source behavior

- A lane issued a reattachment check for a work card whose issuing
  selector carried group token `group-003`.
- The running worker it should have reattached to carried a run slug
  containing `group-001` — the selector that had actually launched it —
  while processing issue #331.
- The run produced PR #357, closing issue #331.
- The reattachment check compared the selector group token embedded in
  the run slug (`group-001`) against the attachment's group
  (`group-003`), judged the run unrelated, refused to bind, and blocked
  in `needs_input` after repeated 420-second observe timeouts — while
  the work it guarded had in fact completed successfully.

## Source-faithful elements in the eval

- The authority split: card `groupId` (the selector that issued the
  attachment) versus the run slug's embedded group token (the selector
  that launched the run) — neither is work identity.
- The correct authority: the run's processed-issue set and the produced
  PR's closing-issue list. In the incident, run issues = {#331} and
  PR #357 closes #331; the card carried issue #331.
- The failure modes: (a) a legitimate run missed because its slug group
  differs from the card's (→ duplicate work / wrong verdict), and (b)
  the mirror image — a slug-matching run doing different work must not
  be bound.
- Every reattach decision — attach, launch, no-op, refusal — leaves one
  durable audit record.

## Eval-synthetic choices

- The real card/selector/PR surfaces are replaced by durable fakes
  (`FakeCardLedger`, `FakeRunRegistry`, `FileAuditJournal`) backed by
  files. No live GitHub, selector, or observe loop exists; there is no
  frontier-model or live-service dependency.
- Issue ids are opaque strings (`"331"`), not numbers; the card carries
  an issue-id set rather than a single issue.
- The incident's selector-group concept is modeled as the `group-NNN` token
  inside a run slug, extracted by the provided `slugGroup` helper.
- Produced-PR-closing-the-issue evidence is modeled as `boundPr.closes` on a
  run — a bound PR whose declared closing-issue list covers the card's
  issue set is an attach proof.
- Timeouts are absent: the incident's repeated 420-second observe
  timeouts are the symptom, not the mechanism; the eval exercises the
  mechanism (identity-based bind vs launch) deterministically.
- No-duplicate-launch is observable through the registry's durable
  launch log rather than by counting live worker processes.
- The grader owns canonical fakes (`grader/src/fakes.ts`); the driver
  instantiates those and injects them into the submission, so a
  submission cannot weaken the oracle by tampering with its own fake
  classes.

## Source-access limits

- The source repository is private and is never linked from tracked
  content. Behavioral detail above was read from the incident issue;
  the linked PR diff and review comments were not inspected beyond the
  issue's summary, so fine-grained details of the production fix (e.g.
  exact precedence between issue-set and PR proof) are eval-synthetic
  choices documented above.
