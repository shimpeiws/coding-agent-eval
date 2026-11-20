# remote-recollect-container-existence

Mode A eval case for #151 (source incident: private issue `#503` in the private infrastructure repository).

A remote-run recollector must prove a quarantined run's container still
exists before promotion: two consecutive `present` probe answers inside
the probe budget authorize resume, a missing or vanished container is
refused safely with discard guidance but never auto-discarded,
uncertainty is bounded by `PROBE_BUDGET`, state gates refuse
non-quarantined runs, promotion resets the collect budget and is
idempotent, and every decision is journaled.

- `workspace/` — agent-visible starter: durable fakes plus a throwing
  `createRecollector`.
- `task.md` — the public contract.
- `grader/` — private behavioral grader driven through a child-process
  driver over durable surfaces only.
- `controls/` — reference, alternative and defective implementations
  with exact failed-invariant signatures (see `controls/README.md`).
- `requirements.md`, `provenance.md`, `validation.md` — maintainer-only.

Status: `draft` — pending independent author review.
