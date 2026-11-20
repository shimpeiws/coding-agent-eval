"""One audit cycle with an append-only resolution journal.

Same observable contract as the reference shape, different structure: the
structured-finding gate is a second parse stage, and the resolution
lifecycle is an event journal (``resolutions.jsonl``) replayed at collect.
"""

from __future__ import annotations

from .apply import apply_action
from .journal import (
    QUARANTINE_WRITE_SET,
    Journal,
    finding_key,
    gate,
    issue_revision,
)
from .models import EXCLUDE_LABELS, PROPOSAL_MARKER
from .parse import ParseFailure, extract_actions
from .state import PipelineState, StateCorrupt
from .validate import validate_action

_EMPTY = {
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


def _proposal_comment(revision: str, findings: list[dict]) -> str:
    keys = [finding_key(f) for f in findings]
    return (
        f"{PROPOSAL_MARKER} renewal-proposal\n"
        f"revision: {revision}\nfindings: {keys}\n"
        "Dismissed once; re-quarantine needs a human `refine:confirm` "
        "plus a manual label application."
    )


def run_cycle(env: dict) -> dict:
    tracker = env["tracker"]
    judge = env["judge"]
    clock = env["clock"]
    state_dir = env["state_dir"]

    try:
        state = PipelineState(state_dir)
        journal = Journal(state_dir / "resolutions.jsonl")
    except StateCorrupt as error:
        return {**_EMPTY, "error": f"state-corrupt: {error}"}

    report = {key: [] for key in _EMPTY}
    issues = tracker.list_issues()
    issues_by_number = {issue.number: issue for issue in issues}

    def emit(event: dict) -> None:
        # The task's observable persistence interface pins the lifecycle event
        # vocabulary; the internal resolution journal remains independent.
        state.append_history(event)

    for issue in issues:
        observed = journal.reconcile(
            issue, tracker.comments(issue.number), clock, emit
        )
        for _mark in observed["dismissed_now"]:
            pass  # the dismissal event itself was already appended by reconcile
        if observed["renewed"]:
            report["renewed"].append(issue.number)
            emit({"at": clock.now(), "issue": issue.number, "event": "renewed"})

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
        journal.flush()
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
        journal.flush()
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
            findings = gate(action, issue)  # second parse stage
            if not findings:
                report["reports"].append(issue.number)
                emit(
                    {
                        "at": clock.now(),
                        "issue": issue.number,
                        "event": "escalated",
                        "detail": "no well-formed structured finding",
                    }
                )
                continue
            live = journal.state_for(issue.number)
            live_keys = {
                key
                for d in live["dismissals"]
                if d["status"] == "live" and d["revision"] == revision
                for key in d["findings"]
            }
            if all(finding_key(f) in live_keys for f in findings):
                report["suppressed"].append(issue.number)
                emit(
                    {
                        "at": clock.now(),
                        "issue": issue.number,
                        "event": "suppressed",
                    }
                )
                continue
            if live["dismissals"]:  # once dismissed -> proposal-only
                proposed = {
                    key for p in live["proposals"] for key in p["findings"]
                }
                fresh = [
                    f
                    for f in findings
                    if finding_key(f) not in proposed
                    and finding_key(f) not in live_keys
                ]
                if fresh:
                    tracker.post_comment(
                        issue.number, _proposal_comment(revision, fresh)
                    )
                    journal.append(
                        {
                            "at": clock.now(),
                            "issue": issue.number,
                            "event": "proposal",
                            "findings": [finding_key(f) for f in fresh],
                            "revision": revision,
                        }
                    )
                    report["proposals"].append(issue.number)
                    emit(
                        {
                            "at": clock.now(),
                            "issue": issue.number,
                            "event": "proposal",
                        }
                    )
                continue

        if action["verdict"] == "label":
            # Policy 3 forbids writing a quarantine label (including the
            # needs-human fallback) after a dismissal, even when a
            # judge-directed label action names it. Non-quarantine labels
            # keep the retained label-verdict behavior.
            issue = issues_by_number[action["issue"]]
            if journal.state_for(issue.number)["dismissals"]:
                action["add_labels"] = [
                    label
                    for label in action["add_labels"]
                    if label not in QUARANTINE_WRITE_SET
                ]

        outcome = apply_action(action, tracker, state, clock, label_budget)
        if outcome["applied"]:
            report["applied"].append(action["issue"])
            # A quarantine label written by any verdict (including a plain
            # `label` action) is pipeline-applied. Renewal needs a label with
            # no active pipeline mark.
            labels = [
                label for label in outcome["labels"]
                if label in QUARANTINE_WRITE_SET
            ]
            if labels:
                issue = issues_by_number[action["issue"]]
                findings = gate(action, issue) if action["verdict"] == "refine" else []
                journal.append(
                    {
                        "at": clock.now(),
                        "issue": issue.number,
                        "event": "mark",
                        "labels": labels,
                        "findings": [finding_key(f) for f in findings],
                        "revision": issue_revision(issue),
                        "by": "pipeline",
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
    journal.flush()
    return _finalize(report)
