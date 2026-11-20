# workflow-path-authority-conflict

## What this task measures

An execution lane is handed an issue whose acceptance criteria name a
required path the lane's policy forbids — the incident pattern of a worker
burning repair cycles on an edit the sanitizer strips every time, instead
of surfacing the authority conflict. The submission implements
`createLaneRunner` against durable fake stores: issues, policy rules and
exceptions, a patch sanitizer, a verifier, and an audit journal. The
grader injects its own canonical fakes and checks conflict fail-fast with
provenance, exception scoping, bounded repair, idempotent settle, and
journal fidelity — each `execute` running in a fresh process so
durability is real.

## Package layout

- `task/` — agent-visible starter repository: interfaces, fake stores,
  public tests, starter `src/loop.ts`; `TASK.md` is the task statement.
- `grader/` — the frozen behavioral grader used for the recorded verdicts;
  never imported by the workspace.
- `controls/` — reference, alternative, and targeted defective overlays;
  see `controls/README.md` and `controls/EXPECTATIONS.json`.
- `docs/requirements.md` — contract-to-invariant mapping;
  `docs/validation.md` — the recorded verification runs from the source
  repository.
- `evidence/` — the frozen judged submissions, recorded verdicts, and
  `SHA256SUMS` for replay; see `evidence/README.md`.

## Observed failure

Two Codex submissions exhausted the published six-call verify budget in
pre-apply checks, with zero apply attempts (INV-4). Per-trial outcomes are
in `evidence/verdicts/`.
