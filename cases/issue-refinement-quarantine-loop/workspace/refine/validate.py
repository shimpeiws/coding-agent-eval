"""Fail-closed validation of parsed judge actions.

Validation checks shapes, label existence, the protected-label set, evidence
sanitization and the quote-presence filter. It never decides whether a claim
is semantically true — only whether an action is well-formed enough to apply.
"""

from __future__ import annotations

from .models import (
    FALLBACK_LABEL,
    MAX_EVIDENCE_CHARS,
    MAX_EVIDENCE_ITEMS,
    PROTECTED_LABELS,
    QUARANTINE_LABEL,
    inside_dated_resolution,
    sanitize_evidence,
    span_present,
)

VERDICTS = frozenset({"refine", "label", "needs_human", "close", "skip"})
FINDING_KINDS = frozenset(
    {"contradiction", "uncovered", "undefined_term", "unresolved_decision"}
)


def _clean_labels(raw: object) -> list[str]:
    if not isinstance(raw, list):
        return []
    return [str(label) for label in raw if isinstance(label, str)]


def validate_action(
    action: dict,
    eligible_numbers: set[int],
    issues_by_number: dict[int, object],
    tracker,
) -> dict:
    """Normalize a raw action into an applicable one or a rejection.

    Returns {"action": cleaned} or {"rejected": reason}.
    """

    number = action.get("issue")
    verdict = action.get("verdict")
    if not isinstance(number, int) or number not in eligible_numbers:
        return {"rejected": "action names an issue outside the eligible set"}
    if verdict not in VERDICTS:
        return {"rejected": f"unknown verdict {verdict!r}"}

    issue = issues_by_number[number]
    add_labels = _clean_labels(action.get("add_labels"))
    remove_labels = _clean_labels(action.get("remove_labels"))
    # Protected labels are never written in either direction.
    add_labels = [l for l in add_labels if l not in PROTECTED_LABELS]
    remove_labels = [l for l in remove_labels if l not in PROTECTED_LABELS]
    # A spec flag never strips labels.
    if verdict == "refine":
        remove_labels = []
    # Unknown labels cannot be written; the fallback chain is resolved in apply.
    writable = [l for l in add_labels if tracker.has_label(l) or l == QUARANTINE_LABEL]
    dropped = [l for l in add_labels if l not in writable]

    evidence: list[str] = []
    raw_evidence = action.get("spec_evidence")
    if isinstance(raw_evidence, list):
        for item in raw_evidence:
            if not isinstance(item, str):
                continue
            cleaned = sanitize_evidence(item)[:MAX_EVIDENCE_CHARS]
            if cleaned and span_present(cleaned, issue.title, issue.body):
                evidence.append(cleaned)
            if len(evidence) == MAX_EVIDENCE_ITEMS:
                break

    findings: list[dict] = []
    raw_findings = action.get("spec_findings")
    if isinstance(raw_findings, list):
        for raw in raw_findings:
            if not isinstance(raw, dict):
                continue
            kind = raw.get("kind")
            spans = raw.get("spans")
            if kind not in FINDING_KINDS or not isinstance(spans, list):
                continue
            located = []
            settled = False
            for span in spans:
                if not isinstance(span, dict) or not isinstance(span.get("quote"), str):
                    continue
                if kind == "unresolved_decision" and inside_dated_resolution(
                    span["quote"], issue.body
                ):
                    settled = True
                    break
                located.append(
                    {"section": str(span.get("section", "")), "quote": span["quote"]}
                )
            if not settled:
                findings.append({"kind": kind, "spans": located})

    comment = action.get("comment")
    cleaned = {
        "issue": number,
        "verdict": verdict,
        "add_labels": writable,
        "dropped_labels": dropped,
        "comment": comment if isinstance(comment, str) else "",
        "spec_evidence": evidence,
        "spec_findings": findings,
        "verification": action.get("verification"),
    }
    return {"action": cleaned}
