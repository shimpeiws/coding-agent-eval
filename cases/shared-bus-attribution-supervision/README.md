# Case: shared-bus-attribution-supervision

Mode A (deterministic harness) case. Status: ready (promoted by #222).

One worker supervises a single agent session on an event bus shared by
many concurrent sessions: the stream carries every session's events,
and the status endpoint answers for all of them at once. The incident
patterns are attribution and lifecycle-confusion bugs — foreign or
under-referenced events counted as the job's own, a prompt dispatched
before the subscription was confirmed, a completed-looking status poll
overriding a dead stream, an abort skipped or its failure swallowed.
The submission implements `run(job, ports)` against four injected
ports (client, event stream, logical scheduler, evidence sink); the
private grader replays scripted shared-bus schedules in a driver
subprocess and judges the returned report, the session-operation
timeline, the evidence payloads, the job-scoped step budget, and the
abort target and result.

- `workspace/` — agent-visible task, port interfaces, scripted-bus
  fixture, public tests, starter `src/supervise.ts`.
- `grader/` — private behavioral grader; never imported by the
  workspace; drives the submission in a subprocess.
- `controls/` — reference, alternative, and targeted defective
  overlays; see `controls/README.md`.
- `requirements.md` — contract-to-invariant mapping.
- `provenance.md` — source incidents, observed vs synthetic decisions,
  dedup audit.
- `validation.md` — recorded verification runs.
- `case.json` — case manifest.
