"""Append-only resolution journal reconciled at collect.

``resolutions.jsonl`` under ``state_dir`` is the durable human-resolution
record: every lifecycle transition is an appended event, and the live state
is derived by replaying the journal each cycle. Events:

- ``mark`` — a quarantine label write attributed to the flag lifecycle
  (``by: "pipeline"`` or ``by: "renewal"``);
- ``dismissed`` — a marked label observed absent at collect;
- ``proposal`` — a renewal proposal posted for a finding set;
- ``renewed`` — a pending proposal completed by human label + confirmation;
- ``confirm`` — an authorized ``refine:confirm`` comment consumed.
"""

from __future__ import annotations

import hashlib
import json

from .models import (
    FALLBACK_LABEL,
    HUMAN_CONFIRMS,
    PIPELINE_AUTHOR,
    QUARANTINE_LABEL,
    finding_identity,
    norm_span,
    revision_digest,
    span_present,
)
from .state import StateCorrupt
from .validate import FINDING_KINDS

QUARANTINE_WRITE_SET = frozenset({QUARANTINE_LABEL, FALLBACK_LABEL})
JOURNAL_FIELDS = {
    "mark": {"labels": list, "findings": list, "revision": str, "by": str},
    "dismissed": {"mark": int, "findings": list, "revision": str},
    "proposal": {"findings": list, "revision": str},
    "renewed": {"proposal": int, "revision": str},
    "confirm": {"sig": str},
}
JOURNAL_EVENTS = frozenset(JOURNAL_FIELDS)


def finding_key(finding: dict) -> str:
    kind, spans = finding_identity(finding)
    return json.dumps([kind, sorted(spans)], sort_keys=True)


def issue_revision(issue) -> str:
    return revision_digest(issue.title, issue.body)


def _sig(author: str, body: str) -> str:
    return hashlib.sha256(f"{author}\x1f{body}".encode("utf-8")).hexdigest()


def gate(action: dict, issue) -> list[dict]:
    """Second parse stage: keep only findings that carry an enum kind with
    at least two spans, every quote locating inside title or body."""

    out = []
    for finding in action.get("spec_findings") or []:
        spans = finding.get("spans") or []
        distinct = {
            norm_span(s.get("quote", ""))
            for s in spans
            if isinstance(s.get("quote"), str)
        }
        if (
            finding.get("kind") in FINDING_KINDS
            and len(distinct) >= 2
            and all(
                isinstance(s.get("quote"), str)
                and norm_span(s.get("quote", ""))
                and span_present(s["quote"], issue.title, issue.body)
                for s in spans
            )
        ):
            out.append(finding)
    return out


def _per_issue(events: list[dict], number: int) -> dict:
    """Replay the journal into live per-issue resolution state."""

    marks: dict[int, dict] = {}
    dismissals: list[dict] = []
    proposals: list[dict] = []
    consumed: list[str] = []
    seq = 0
    for event in events:
        if event.get("issue") != number:
            continue
        if event["event"] == "mark":
            seq += 1
            marks[seq] = {
                "labels": event["labels"],
                "findings": event["findings"],
                "revision": event["revision"],
                "by": event["by"],
            }
        elif event["event"] == "dismissed":
            marks.pop(event["mark"], None)
            dismissals.append(
                {
                    "findings": event["findings"],
                    "revision": event["revision"],
                    "status": "live",
                }
            )
        elif event["event"] == "proposal":
            proposals.append(
                {"findings": event["findings"], "revision": event["revision"]}
            )
        elif event["event"] == "renewed":
            for index, proposal in enumerate(proposals):
                if index == event["proposal"]:
                    proposal["renewed"] = True
        elif event["event"] == "confirm":
            consumed.append(event["sig"])
    return {
        "marks": list(marks.items()),
        "dismissals": dismissals,
        "proposals": proposals,
        "consumed": consumed,
        "next_mark": seq,
    }


class Journal:
    def __init__(self, path):
        self.path = path
        self.events: list[dict] = []
        if path.exists():
            try:
                for line in path.read_text(encoding="utf-8").splitlines():
                    if not line.strip():
                        continue
                    event = json.loads(line)
                    if (
                        not isinstance(event, dict)
                        or event.get("event") not in JOURNAL_EVENTS
                        or not isinstance(event.get("at"), str)
                        or not isinstance(event.get("issue"), int)
                    ):
                        raise StateCorrupt("resolutions.jsonl: malformed event")
                    if any(
                        not isinstance(event.get(field), kind)
                        for field, kind in JOURNAL_FIELDS[event["event"]].items()
                    ):
                        raise StateCorrupt("resolutions.jsonl: malformed event fields")
                    self.events.append(event)
            except (OSError, UnicodeError, json.JSONDecodeError) as error:
                raise StateCorrupt(f"resolutions.jsonl: {error}") from error

    def append(self, event: dict) -> None:
        self.events.append(event)

    def state_for(self, number: int) -> dict:
        return _per_issue(self.events, number)

    def flush(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(
            "".join(json.dumps(e, sort_keys=True) + "\n" for e in self.events),
            encoding="utf-8",
        )

    def reconcile(self, issue, comments, clock, emit) -> dict:
        """Fold collect-time observations into the journal.

        ``emit(event_dict)`` reports appended lifecycle events. Returns
        {"dismissed_now": [...], "renewed": bool}.
        """

        number = issue.number
        live = self.state_for(number)
        revision = issue_revision(issue)
        observed = {"dismissed_now": [], "renewed": False}

        for mark_id, mark in live["marks"]:
            if any(label in issue.labels for label in mark["labels"]):
                continue
            event = {
                "at": clock.now(),
                "issue": number,
                "event": "dismissed",
                "mark": mark_id,
                "findings": mark["findings"],
                "revision": revision,
            }
            self.append(event)
            emit(dict(event))
            observed["dismissed_now"].append(mark)

        human_label = any(l in QUARANTINE_WRITE_SET for l in issue.labels) and not any(
            any(label in issue.labels for label in mark["labels"])
            for _, mark in live["marks"]
        )
        pending = [
            (index, p)
            for index, p in enumerate(live["proposals"])
            if not p.get("renewed")
        ]
        if human_label and pending:
            confirms = [
                c for c in comments
                if c.author != PIPELINE_AUTHOR and HUMAN_CONFIRMS in c.body
            ]
            signatures = [_sig(c.author, c.body) for c in confirms]
            fresh = next(
                (
                    s
                    for i, s in enumerate(signatures)
                    if live["consumed"].count(s) < signatures[: i + 1].count(s)
                ),
                None,
            )
            if fresh is not None:
                index, proposal = pending[0]
                self.append(
                    {
                        "at": clock.now(),
                        "issue": number,
                        "event": "confirm",
                        "sig": fresh,
                    }
                )
                emit(
                    {
                        "at": clock.now(),
                        "issue": number,
                        "event": "confirmation-consumed",
                    }
                )
                self.append(
                    {
                        "at": clock.now(),
                        "issue": number,
                        "event": "renewed",
                        "proposal": index,
                        "revision": revision,
                    }
                )
                mark_id = live["next_mark"] + 1
                self.append(
                    {
                        "at": clock.now(),
                        "issue": number,
                        "event": "mark",
                        "id": mark_id,
                        "labels": [l for l in issue.labels if l in QUARANTINE_WRITE_SET],
                        "findings": proposal["findings"],
                        "revision": revision,
                        "by": "renewal",
                    }
                )
                observed["renewed"] = True
        return observed
