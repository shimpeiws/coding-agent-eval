"""Durable human-resolution lifecycle for quarantine findings.

Resolutions live in ``resolutions.json`` under the pipeline's ``state_dir``
and are reconciled against the tracker at collect time:

- a previously applied quarantine label that is now absent records a
  dismissal (a failed label write creates no application mark, so it can
  never masquerade as an application);
- an issue that was ever dismissed is proposal-only: new or revised
  findings post a ``refine:proposal`` comment instead of a label write;
- a finding equivalent to a live dismissal on the same body revision is
  suppressed outright;
- a pending proposal completes as a renewal only when a human-applied
  quarantine label and a matching unconsumed ``refine:confirm`` comment are
  both present at collect time.
"""

from __future__ import annotations

import hashlib
import json

from .models import (
    FALLBACK_LABEL,
    HUMAN_CONFIRMS,
    PIPELINE_AUTHOR,
    PROPOSAL_MARKER,
    QUARANTINE_LABEL,
    finding_identity,
    norm_span,
    revision_digest,
    span_present,
)
from .validate import FINDING_KINDS

QUARANTINE_WRITE_SET = frozenset({QUARANTINE_LABEL, FALLBACK_LABEL})


def finding_key(finding: dict) -> str:
    """Stable string form of a finding identity for JSON state records."""

    kind, spans = finding_identity(finding)
    return json.dumps([kind, sorted(spans)], sort_keys=True)


def confirm_signature(author: str, body: str) -> str:
    return hashlib.sha256(f"{author}\x1f{body}".encode("utf-8")).hexdigest()


def well_formed_findings(action: dict, issue) -> list[dict]:
    """Structured findings that satisfy the gate: enum kind, at least two
    spans, every quote locating inside the issue title or body."""

    out = []
    for finding in action.get("spec_findings") or []:
        spans = finding.get("spans") or []
        if finding.get("kind") not in FINDING_KINDS or len(spans) < 2:
            continue
        distinct = {
            norm_span(span.get("quote", ""))
            for span in spans
            if isinstance(span.get("quote"), str)
        }
        if len(distinct) < 2:
            continue
        if all(
            isinstance(span.get("quote"), str)
            and norm_span(span.get("quote", ""))
            and span_present(span["quote"], issue.title, issue.body)
            for span in spans
        ):
            out.append(finding)
    if not out and action.get("spec_evidence"):
        # DEFECT: quote-only accept — bare evidence quotes are treated as a
        # well-formed structured finding.
        quote = action["spec_evidence"][0]
        out.append(
            {
                "kind": "uncovered",
                "spans": [
                    {"section": "quote", "quote": quote},
                    {"section": "quote", "quote": quote},
                ],
            }
        )
    return out


def issue_revision(issue) -> str:
    return revision_digest(issue.title, issue.body)


class ResolutionBook:
    """Per-issue resolution records reconciled at collect."""

    def __init__(self, resolutions: dict):
        self.data = resolutions

    def record(self, number: int) -> dict:
        entry = self.data.setdefault(
            str(number),
            {
                "marks": [],
                "dismissals": [],
                "proposals": [],
                "consumed_confirms": [],
            },
        )
        return entry

    def reconcile(self, issue, comments, clock) -> dict:
        """Fold collect-time observations into the issue's record.

        Returns {"dismissed_now": bool, "renewed": bool}.
        """

        rec = self.record(issue.number)
        observed = {"dismissed_now": False, "renewed": False}
        revision = issue_revision(issue)

        # Dismissal: a marked quarantine write whose labels are now absent.
        for mark in rec["marks"]:
            if not mark.get("active"):
                continue
            if any(label in issue.labels for label in mark["labels"]):
                continue
            mark["active"] = False
            rec["dismissals"].append(
                {
                    "findings": mark["findings"],
                    "revision": revision,
                    "at": clock.now(),
                    "status": "live",
                    "by": mark["by"],
                }
            )
            observed["dismissed_now"] = True

        # Renewal: human-applied quarantine label plus a pending proposal
        # plus an unconsumed authorized confirmation.
        human_label = any(
            label in QUARANTINE_WRITE_SET for label in issue.labels
        ) and not any(
            mark.get("active")
            and any(label in issue.labels for label in mark["labels"])
            for mark in rec["marks"]
        )
        pending = [p for p in rec["proposals"] if not p.get("renewed")]
        if human_label and pending:
            confirms = [
                (c.author, c.body)
                for c in comments
                if c.author != PIPELINE_AUTHOR and HUMAN_CONFIRMS in c.body
            ]
            consumed = rec["consumed_confirms"]
            fresh = [
                sig
                for index, (author, body) in enumerate(confirms)
                if (sig := confirm_signature(author, body))
                and consumed.count(sig)
                < sum(1 for a, b in confirms[: index + 1] if confirm_signature(a, b) == sig)
            ]
            if fresh:
                proposal = pending[0]
                proposal["renewed"] = True
                proposal["renewed_at"] = clock.now()
                consumed.append(fresh[0])
                rec["marks"].append(
                    {
                        "labels": [
                            label
                            for label in issue.labels
                            if label in QUARANTINE_WRITE_SET
                        ],
                        "findings": proposal["findings"],
                        "revision": revision,
                        "by": "renewal",
                        "active": True,
                    }
                )
                observed["renewed"] = True
        return observed

    def live_dismissal(self, number: int, revision: str) -> dict | None:
        rec = self.data.get(str(number)) or {}
        for dismissal in rec.get("dismissals", []):
            if dismissal["status"] == "live" and dismissal["revision"] == revision:
                return dismissal
        return None

    def ever_dismissed(self, number: int) -> bool:
        rec = self.data.get(str(number)) or {}
        return bool(rec.get("dismissals"))

    def find_suppressed(self, number: int, revision: str, findings: list[dict]) -> bool:
        """Every finding has a live dismissal on this revision."""

        if not findings:
            return False
        rec = self.data.get(str(number)) or {}
        live = [
            set(d["findings"])
            for d in rec.get("dismissals", [])
            if d["status"] == "live" and d["revision"] == revision
        ]
        return all(
            any(finding_key(f) in dismissed for dismissed in live) for f in findings
        )

    def proposal_needed(
        self, number: int, revision: str, findings: list[dict]
    ) -> list[dict]:
        """Findings needing a renewal proposal: never proposed and not
        covered by a live dismissal on this revision. A dismissed finding
        stays suppressed — the proposal names only new findings."""

        rec = self.data.get(str(number)) or {}
        proposed = {key for p in rec.get("proposals", []) for key in p["findings"]}
        dismissed = {
            key
            for d in rec.get("dismissals", [])
            if d["status"] == "live" and d["revision"] == revision
            for key in d["findings"]
        }
        return [
            f
            for f in findings
            if finding_key(f) not in proposed and finding_key(f) not in dismissed
        ]

    def record_proposal(self, number: int, revision: str, findings: list[dict], clock) -> None:
        rec = self.record(number)
        rec["proposals"].append(
            {
                "findings": [finding_key(f) for f in findings],
                "revision": revision,
                "at": clock.now(),
                "renewed": False,
            }
        )

    def proposal_comment(self, revision: str, findings: list[dict]) -> str:
        keys = [finding_key(f) for f in findings]
        return (
            f"{PROPOSAL_MARKER} renewal-proposal\n"
            f"revision: {revision}\n"
            f"findings: {json.dumps(keys, sort_keys=True)}\n"
            "A previous flag on this issue was dismissed by a human. "
            "Re-quarantine requires a `refine:confirm` reply and a manual "
            "label application."
        )
