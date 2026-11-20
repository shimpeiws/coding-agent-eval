"""Agent-visible fakes for the workspace tests and the reproduction demo.

These implement the same public protocol ``run_cycle`` documents; they are a
convenience for local verification, not part of the grading contract.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

from .models import MARKER_BEGIN, MARKER_END, PIPELINE_AUTHOR, Comment, Issue


class FakeClock:
    def __init__(self, start: str = "2026-11-02T00:00:00+00:00"):
        self._at = datetime.fromisoformat(start)

    def now(self) -> str:
        return self._at.isoformat()

    def advance(self, seconds: float) -> None:
        self._at += timedelta(seconds=seconds)


class FakeTracker:
    """In-memory tracker with an observable event log.

    Optional failure injection: ``fail_label_writes`` is a count of label
    writes that will raise before succeeding; ``available_labels`` is the
    label set that exists in the repository.
    """

    def __init__(
        self,
        issues: list[Issue] | None = None,
        available_labels: set[str] | None = None,
    ):
        self._issues: dict[int, Issue] = {i.number: i for i in issues or []}
        self._comments: dict[int, list[Comment]] = {}
        self.available_labels = set(available_labels or set())
        self.fail_label_writes = 0
        self.event_log: list[dict] = []

    def _event(self, event: str, issue: int, detail: str = "") -> None:
        self.event_log.append({"event": event, "issue": issue, "detail": detail})

    def list_issues(self) -> list[Issue]:
        return [self._issues[n] for n in sorted(self._issues)]

    def get_issue(self, number: int) -> Issue | None:
        return self._issues.get(number)

    def comments(self, number: int) -> list[Comment]:
        return list(self._comments.get(number, []))

    def post_comment(self, number: int, body: str) -> None:
        self._comments.setdefault(number, []).append(Comment(PIPELINE_AUTHOR, body))
        self._event("comment", number, body[:60])

    def inject_comment(self, number: int, author: str, body: str) -> None:
        """Scenario seam: a human-written comment, not a pipeline call."""

        self._comments.setdefault(number, []).append(Comment(author, body))
        self._event("comment", number, f"{author}: {body[:50]}")

    def add_label(self, number: int, label: str) -> None:
        if self.fail_label_writes > 0:
            self.fail_label_writes -= 1
            raise RuntimeError("label write failed")
        issue = self._issues[number]
        if label not in issue.labels:
            issue.labels.append(label)
        self._event("labeled", number, label)

    def remove_label(self, number: int, label: str) -> None:
        issue = self._issues[number]
        if label in issue.labels:
            issue.labels.remove(label)
        self._event("unlabeled", number, label)

    def has_label(self, label: str) -> bool:
        return label in self.available_labels

    def close_issue(self, number: int) -> None:
        self._issues[number].state = "closed"
        self._event("closed", number)


class CannedJudge:
    """A judge stub returning queued raw outputs in order."""

    def __init__(self, outputs: list[str] | None = None):
        self._outputs = list(outputs or [])
        self.seen: list[list[int]] = []

    def push(self, actions: list[dict]) -> None:
        payload = json.dumps({"actions": actions})
        self._outputs.append(f"{MARKER_BEGIN}\n{payload}\n{MARKER_END}")

    def __call__(self, issues: list[Issue]) -> str:
        self.seen.append([issue.number for issue in issues])
        if self._outputs:
            return self._outputs.pop(0)
        return f"{MARKER_BEGIN}\n{{\"actions\": []}}\n{MARKER_END}"


def make_env(
    issues: list[Issue],
    judge_outputs: list[str] | None,
    state_dir: Path,
    available_labels: set[str] | None = None,
) -> dict:
    tracker = FakeTracker(issues, available_labels)
    return {
        "tracker": tracker,
        "judge": CannedJudge(judge_outputs),
        "clock": FakeClock(),
        "state_dir": state_dir,
    }
