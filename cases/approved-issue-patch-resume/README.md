# approved-issue-patch-resume

Mode A evaluation case. An approved patch plan applies steps to a
tracker issue; an interruption can leave the body updated while the
label removal never ran. A restart must recognize the plan's own
recorded effects, refuse stale approvals touched by third parties,
and preserve provable results when the outcome window is unknown.

Based on incident `DF-88` / `DF-PR-89`. See `task.md` (agent-visible
contract), `requirements.md`, `provenance.md`, and `validation.md`.
