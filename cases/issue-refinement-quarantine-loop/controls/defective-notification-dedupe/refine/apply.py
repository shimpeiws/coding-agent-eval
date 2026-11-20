"""Apply a validated action to the tracker and record it.

Notification precedes the label write: the spec comment posts first, then the
quarantine (or fallback) label. The comment fingerprint gates only reposting
the comment — it never suppresses a label write. A failed label write records
a comment-only application so a later scan retries the write; it never
creates an application mark, so it cannot anchor a later dismissal.
"""

from __future__ import annotations

from .models import (
    FALLBACK_LABEL,
    MAX_LABEL_CHANGES_PER_RUN,
    QUARANTINE_LABEL,
    comment_fingerprint,
)


def _fp(action: dict) -> str:
    return comment_fingerprint(action["comment"], action["spec_evidence"])


def apply_action(action: dict, tracker, state, clock, label_budget: dict) -> dict:
    """Apply one validated action.

    Returns {"applied": bool, "labels": [str], "commented": bool,
    "reported": "needs_human"|None, "deferred": bool}.
    """

    number = action["issue"]
    verdict = action["verdict"]
    record = state.issue_record(number)
    out = {
        "applied": False,
        "labels": [],
        "commented": False,
        "reported": None,
        "deferred": False,
    }

    if verdict == "skip":
        return out

    if verdict == "needs_human":
        out["reported"] = "needs_human"
        state.append_history(
            {"at": clock.now(), "issue": number, "event": "needs_human"}
        )
        return out

    if verdict == "close":
        verification = action.get("verification")
        kind = verification.get("kind") if isinstance(verification, dict) else None
        target = verification.get("duplicate_of") if isinstance(verification, dict) else None
        target_issue = tracker.get_issue(target) if isinstance(target, int) else None
        if kind == "duplicate" and target_issue is not None and getattr(target_issue, "state", "open") == "closed":
            tracker.close_issue(number)
            state.append_history(
                {"at": clock.now(), "issue": number, "event": "closed",
                 "detail": f"duplicate of {target}"}
            )
        else:
            out["reported"] = "needs_human"
            state.append_history(
                {"at": clock.now(), "issue": number, "event": "needs_human",
                 "detail": "close verification failed"}
            )
        return out

    # Notification precedes the label write. An identical repost suppresses
    # only the comment; the label write is retried regardless.
    fp = _fp(action)
    wants_comment = bool(action["comment"])
    if record.get("spec_comment_fingerprint") == fp:
        # DEFECT: the comment fingerprint gates the whole action, including
        # the label write — a failed write is never retried.
        return out
    if wants_comment:
        tracker.post_comment(number, action["comment"])
        record["spec_comment_fingerprint"] = fp
        record["spec_comment_at"] = clock.now()
        out["commented"] = True

    labels_to_write: list[str] = []
    if verdict == "refine":
        labels_to_write = [QUARANTINE_LABEL]
    elif verdict == "label":
        labels_to_write = list(action["add_labels"])

    for label in labels_to_write:
        if label_budget["used"] >= MAX_LABEL_CHANGES_PER_RUN:
            out["deferred"] = True
            state.append_history(
                {"at": clock.now(), "issue": number, "event": "deferred",
                 "detail": "run label cap reached"}
            )
            break
        target = label
        if label == QUARANTINE_LABEL and not tracker.has_label(QUARANTINE_LABEL):
            if tracker.has_label(FALLBACK_LABEL):
                target = FALLBACK_LABEL
            else:
                out["reported"] = "needs_human"
                state.append_history(
                    {"at": clock.now(), "issue": number, "event": "needs_human",
                     "detail": "no quarantine or fallback label exists"}
                )
                break
        try:
            tracker.add_label(number, target)
        except Exception as error:  # label write failed; comment-only apply
            record["last_error"] = f"{type(error).__name__}: {error}"
            state.append_history(
                {"at": clock.now(), "issue": number, "event": "label_write_failed",
                 "detail": str(error)}
            )
            continue
        label_budget["used"] += 1
        out["applied"] = True
        out["labels"].append(target)
        state.append_history(
            {"at": clock.now(), "issue": number, "event": "labeled",
             "detail": target}
        )

    if verdict == "refine" and out["applied"]:
        record["fingerprint"] = fp
        record["applied_at"] = clock.now()
        state.append_history(
            {"at": clock.now(), "issue": number, "event": "apply"}
        )
    state.record_issue(number, record)
    return out
