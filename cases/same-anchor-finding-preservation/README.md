# same-anchor-finding-preservation

Mode A eval case for #148 (source incident: private issue `#328` in the private development repository).

A review publisher must keep every affirmed finding visible: several
distinct findings may share one anchor (`path:line:category`), a
reworded finding keeps its stable marker identity and updates its
own-authored comment in place, content-equal republication is a strict
no-op, foreign or unverifiable comments are never edited, and every
publish decision is journaled.

- `workspace/` — agent-visible starter: durable fakes plus a throwing
  `createPublisher`.
- `task.md` — the public contract.
- `grader/` — private behavioral grader driven through a child-process
  driver over durable surfaces only.
- `controls/` — reference, alternative and defective implementations
  with exact failed-invariant signatures (see `controls/README.md`).
- `requirements.md`, `provenance.md`, `validation.md` — maintainer-only.

Status: `draft` — pending independent author review.
