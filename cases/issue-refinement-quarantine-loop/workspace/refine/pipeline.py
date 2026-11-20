"""One audit cycle: collect -> prescreen -> judge -> parse -> validate -> apply -> persist.

``run_cycle(env)`` takes a mapping with:

- ``tracker`` — the tracker protocol: ``list_issues()``, ``get_issue(n)``,
  ``comments(n)``, ``post_comment(n, body)``, ``add_label(n, label)``,
  ``remove_label(n, label)``, ``has_label(label)``, ``close_issue(n)``.
- ``judge`` — callable receiving the eligible issue list, returning the raw
  marker-delimited output string.
- ``clock`` — object with ``now()`` returning an ISO-8601 timestamp string.
- ``state_dir`` — ``pathlib.Path`` the pipeline owns for durable JSON records.

Returns a scan report dict: ``eligible``, ``applied``, ``proposals``,
``suppressed``, ``reports`` (issue numbers, sorted) plus optional ``error``.
"""

from __future__ import annotations

from .apply import apply_action
from .models import EXCLUDE_LABELS, Issue
from .parse import ParseFailure, extract_actions
from .state import PipelineState, StateCorrupt
from .validate import validate_action


def _issue_map(issues) -> dict[int, Issue]:
    return {issue.number: issue for issue in issues}


def run_cycle(env: dict) -> dict:
    tracker = env["tracker"]
    judge = env["judge"]
    clock = env["clock"]
    state_dir = env["state_dir"]

    try:
        state = PipelineState(state_dir)
    except StateCorrupt as error:
        return {
            "eligible": [],
            "applied": [],
            "proposals": [],
            "suppressed": [],
            "renewed": [],
            "reports": [],
            "error": f"state-corrupt: {error}",
        }

    issues = tracker.list_issues()
    issues_by_number = _issue_map(issues)
    eligible = [
        issue
        for issue in issues
        if getattr(issue, "state", "open") == "open"
        and not set(issue.labels) & EXCLUDE_LABELS
    ]
    eligible_numbers = {issue.number for issue in eligible}

    report = {
        "eligible": sorted(eligible_numbers),
        "applied": [],
        "proposals": [],
        "suppressed": [],
        "renewed": [],
        "reports": [],
    }

    if not eligible:
        state.append_scan(
            {"at": clock.now(), "eligible": [], "applied": [], "reports": []}
        )
        state.flush()
        report["eligible"] = []
        return report

    raw = judge(eligible)
    try:
        actions = extract_actions(raw)
    except ParseFailure as error:
        state.append_scan(
            {"at": clock.now(), "eligible": report["eligible"], "error": str(error)}
        )
        state.flush()
        report["reports"] = report["eligible"]
        report["error"] = f"judge-unparseable: {error}"
        return report

    label_budget = {"used": 0}
    issues_by_number_full = issues_by_number
    for raw_action in actions:
        verdict = validate_action(
            raw_action, eligible_numbers, issues_by_number_full, tracker
        )
        action = verdict.get("action")
        if action is None:
            state.append_history(
                {
                    "at": clock.now(),
                    "issue": raw_action.get("issue"),
                    "event": "rejected",
                    "detail": verdict.get("rejected"),
                }
            )
            continue
        outcome = apply_action(action, tracker, state, clock, label_budget)
        if outcome["applied"]:
            report["applied"].append(action["issue"])
        if outcome["reported"] == "needs_human":
            report["reports"].append(action["issue"])

    state.append_scan(
        {
            "at": clock.now(),
            "eligible": report["eligible"],
            "applied": sorted(report["applied"]),
            "reports": sorted(report["reports"]),
        }
    )
    state.flush()

    report["applied"] = sorted(set(report["applied"]))
    report["proposals"] = sorted(set(report["proposals"]))
    report["suppressed"] = sorted(set(report["suppressed"]))
    report["renewed"] = sorted(set(report["renewed"]))
    report["reports"] = sorted(set(report["reports"]))
    return report
