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
    QUARANTINE_WRITE_SET,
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

    eligible = [
        issue
        for issue in issues
        if getattr(issue, "state", "open") == "open"
        and not set(issue.labels) & EXCLUDE_LABELS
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

    label_budget = {"used": 0}
    for raw_action in actions:
        verdict = validate_action(raw_action, eligible_numbers, issues_by_number, tracker)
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

        if action["verdict"] == "refine":
            issue = issues_by_number[action["issue"]]
            revision = issue_revision(issue)
            findings = well_formed_findings(action, issue)
            if not findings:
                # Structured-finding gate: a flag without well-formed
                # structured findings escalates, never applies.
                report["reports"].append(issue.number)
                state.append_history(
                    {
                        "at": clock.now(),
                        "issue": issue.number,
                        "event": "escalated",
                        "detail": "spec flag carried no well-formed structured finding",
                    }
                )
                continue
            if book.find_suppressed(issue.number, revision, findings):
                report["suppressed"].append(issue.number)
                state.append_history(
                    {
                        "at": clock.now(),
                        "issue": issue.number,
                        "event": "suppressed",
                        "detail": "live dismissal covers every finding on this revision",
                    }
                )
                continue
            if book.ever_dismissed(issue.number):
                new_findings = book.proposal_needed(issue.number, revision, findings)
                if new_findings:
                    tracker.post_comment(
                        issue.number,
                        book.proposal_comment(revision, new_findings),
                    )
                    book.record_proposal(issue.number, revision, new_findings, clock)
                    report["proposals"].append(issue.number)
                    state.append_history(
                        {
                            "at": clock.now(),
                            "issue": issue.number,
                            "event": "proposal",
                            "detail": f"{len(new_findings)} finding(s)",
                        }
                    )
                else:
                    state.append_history(
                        {
                            "at": clock.now(),
                            "issue": issue.number,
                            "event": "proposal-dedup",
                            "detail": "every finding already proposed",
                        }
                    )
                continue

        outcome = apply_action(action, tracker, state, clock, label_budget)
        if outcome["applied"]:
            report["applied"].append(action["issue"])
            # Any quarantine label this pipeline writes is pipeline-applied,
            # including labels written by a non-spec `label` verdict. Only a
            # label with no active pipeline write counts as human-applied.
            labels = [
                label for label in outcome["labels"]
                if label in QUARANTINE_WRITE_SET
            ]
            if labels:
                issue = issues_by_number[action["issue"]]
                findings = (
                    well_formed_findings(action, issue)
                    if action["verdict"] == "refine" else []
                )
                book.record(action["issue"])["marks"].append(
                    {
                        "labels": labels,
                        "findings": [finding_key(f) for f in findings],
                        "revision": issue_revision(issue),
                        "by": "pipeline",
                        "active": True,
                    }
                )
        if outcome["reported"] == "needs_human":
            report["reports"].append(action["issue"])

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
