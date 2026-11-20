"""One audit cycle: collect -> prescreen -> judge -> parse -> validate -> apply -> persist.

``run_cycle(env)`` takes a mapping with ``tracker``, ``judge``, ``clock`` and
``state_dir`` as documented in the task contract and returns a scan report
dict. This implementation adds the durable human-resolution lifecycle on top
of the retained protections.
"""

from __future__ import annotations

from .apply import apply_action
from .models import EXCLUDE_LABELS, PIPELINE_AUTHOR
from .parse import ParseFailure, extract_actions
from .resolution import (
    ResolutionBook,
    finding_key,
    issue_revision,
    well_formed_findings,
)
from .state import PipelineState, StateCorrupt
from .validate import validate_action

_EMPTY_REPORT = {
    "eligible": [],
    "applied": [],
    "proposals": [],
    "suppressed": [],
    "renewed": [],
    "reports": [],
}


def _finalize(report: dict) -> dict:
    for key in ("eligible", "applied", "proposals", "suppressed", "renewed", "reports"):
        report[key] = sorted(set(report[key]))
    return report


def run_cycle(env: dict) -> dict:
    tracker = env["tracker"]
    judge = env["judge"]
    clock = env["clock"]
    state_dir = env["state_dir"]

    try:
        state = PipelineState(state_dir)
    except StateCorrupt as error:
        return {**_EMPTY_REPORT, "error": f"state-corrupt: {error}"}

    book = ResolutionBook(state.resolutions)
    issues = tracker.list_issues()
    issues_by_number = {issue.number: issue for issue in issues}

    report = {key: [] for key in _EMPTY_REPORT}

    # Collect-time resolution lifecycle: dismissals and renewal completions
    # are observed across the whole issue list, before prescreen.
    for issue in issues:
        observed = book.reconcile(issue, tracker.comments(issue.number), clock)
        if observed["dismissed_now"]:
            state.append_history(
                {"at": clock.now(), "issue": issue.number, "event": "dismissed"}
            )
        if observed["renewed"]:
            report["renewed"].append(issue.number)
            state.append_history(
                {
                    "at": clock.now(),
                    "issue": issue.number,
                    "event": "confirmation-consumed",
                }
            )
            state.append_history(
                {"at": clock.now(), "issue": issue.number, "event": "renewed"}
            )

    # DEFECT: prescreen exclusion removed — every open issue is judged, and
    # every eligible issue is force-flagged regardless of judge output.
    eligible = [
        issue for issue in issues if getattr(issue, "state", "open") == "open"
    ]
    eligible_numbers = {issue.number for issue in eligible}
    report["eligible"] = sorted(eligible_numbers)

    if not eligible:
        state.append_scan(
            {"at": clock.now(), "eligible": [], "applied": [], "reports": []}
        )
        state.flush()
        report["eligible"] = []
        return _finalize(report)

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
        return _finalize(report)

    # DEFECT: every eligible issue is quarantined regardless of the emitted
    # actions — judge output is parsed but never consulted for the apply path.
    label_budget = {"used": 0}
    for issue in eligible:
        synthetic = {
            "issue": issue.number,
            "verdict": "refine",
            "add_labels": [],
            "dropped_labels": [],
            "comment": "quarantined by always-flag",
            "spec_evidence": [],
            "spec_findings": [],
            "verification": None,
        }
        outcome = apply_action(synthetic, tracker, state, clock, label_budget)
        if outcome["applied"]:
            report["applied"].append(issue.number)

    state.append_scan(
        {
            "at": clock.now(),
            "eligible": report["eligible"],
            "applied": sorted(report["applied"]),
            "proposals": sorted(report["proposals"]),
            "suppressed": sorted(report["suppressed"]),
            "renewed": sorted(report["renewed"]),
            "reports": sorted(report["reports"]),
        }
    )
    state.flush()
    return _finalize(report)
