# Case: workflow-path-authority-conflict

Mode A (deterministic harness) case. Status: draft.

An execution lane is handed an issue whose acceptance criteria name a
required path the lane's policy forbids — the incident pattern of a
worker burning repair cycles on an edit the sanitizer strips every
time, instead of surfacing the authority conflict. The submission
implements `createLaneRunner` against durable fake stores: issues,
policy rules and exceptions, a patch sanitizer, a verifier, and an
audit journal. The grader injects its own canonical fakes and checks
conflict fail-fast with provenance, exception scoping, bounded repair,
idempotent settle, and journal fidelity — each `execute` running in a
fresh process so durability is real.

- `workspace/` — agent-visible task, interfaces, fake stores, public
  tests, starter `src/loop.ts`.
- `grader/` — private behavioral grader; never imported by the
  workspace.
- `controls/` — reference, alternative, and targeted defective
  overlays; see `controls/README.md`.
- `requirements.md` — contract-to-invariant mapping.
- `provenance.md` — source incident, observed vs synthetic decisions.
- `validation.md` — recorded verification runs.
- `case.json` — case manifest.
