# Intermediate-state fixtures

Maintainer-only. Never copied into an agent workspace.

A Mode B case creates `intermediate/<state-id>/` containing:

- `fixture.json` — the source revision (or `synthetic:<state-id>` label), a
  `base` reference, paths to `remove`, and any metadata needed to reproduce
  the state. `base` is a discriminated union: `{"type": "revision",
  "ref": "<sha>"}` for a tracked revision, `{"type": "case",
  "ref": "<case-relative path>"}` for a tracked parent in this repository, or
  `{"type": "snapshot", "path": "base/"}` when no tracked parent exists (only
  this variant adds a `base/` subtree inside the fixture directory).
- `overlay/` — tracked files copied over the base with the same overlay
  semantics as `controls/`.
- `manifest.json` — `{"files": [{"path", "sha256", "mode"}...],
  "digest": "sha256:<hex>"}` covering every file under the fixture directory
  except `manifest.json` itself (`fixture.json` included), `files` sorted by
  `path`, and `digest` the sha256 of the canonical serialization of `files`.

The case's `workspace/` is the materialized result. To regenerate it, resolve
the `base` reference and copy that tracked tree to a temporary directory,
apply `remove` and `overlay/`, replace `workspace/`, recompute
`manifest.json`, and confirm the public tests pass while the single review
finding still reproduces. The base, overlay, removals, and manifest are all
tracked, so the state needs no untracked history.
