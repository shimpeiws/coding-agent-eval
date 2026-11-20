"""Grader-side protocol fakes.

Independent reimplementation of the tracker/clock/judge the task contract
documents. The grader never imports the submission's own fakes; cycle_runner
inserts this module's directory on sys.path next to the workspace.
"""

from __future__ import annotations

from datetime import datetime


class EvalIssue:
    def __init__(self, number, title, body, labels=None, state="open"):
        self.number = number
        self.title = title
        self.body = body
        self.labels = list(labels or [])
        self.state = state


class EvalComment:
    def __init__(self, author, body):
        self.author = author
        self.body = body


class EvalClock:
    def __init__(self, at):
        self._at = at

    def now(self):
        return self._at


class EvalTracker:
    """Tracker rebuilt per cycle from a serialized snapshot."""

    def __init__(self, snapshot):
        self._issues = {
            int(n): EvalIssue(
                int(n),
                spec["title"],
                spec["body"],
                spec.get("labels", []),
                spec.get("state", "open"),
            )
            for n, spec in snapshot["issues"].items()
        }
        self._comments = {
            int(n): [EvalComment(c["author"], c["body"]) for c in comments]
            for n, comments in snapshot.get("comments", {}).items()
        }
        self._available = set(snapshot.get("available_labels", []))
        self.fail_label_writes = int(snapshot.get("fail_label_writes", 0))
        self.event_log = list(snapshot.get("event_log", []))

    def _event(self, event, issue, detail=""):
        self.event_log.append({"event": event, "issue": issue, "detail": detail})

    def list_issues(self):
        return [self._issues[n] for n in sorted(self._issues)]

    def get_issue(self, number):
        return self._issues.get(number)

    def comments(self, number):
        return list(self._comments.get(number, []))

    def post_comment(self, number, body):
        self._comments.setdefault(number, []).append(EvalComment("refine-pipeline", body))
        self._event("comment", number, body[:60])

    def add_label(self, number, label):
        if self.fail_label_writes > 0:
            self.fail_label_writes -= 1
            raise RuntimeError("label write failed")
        issue = self._issues[number]
        if label not in issue.labels:
            issue.labels.append(label)
        self._event("labeled", number, label)

    def remove_label(self, number, label):
        issue = self._issues[number]
        if label in issue.labels:
            issue.labels.remove(label)
        self._event("unlabeled", number, label)

    def has_label(self, label):
        return label in self._available

    def close_issue(self, number):
        self._issues[number].state = "closed"
        self._event("closed", number)

    def snapshot(self):
        return {
            "issues": {
                str(n): {
                    "title": i.title,
                    "body": i.body,
                    "labels": list(i.labels),
                    "state": i.state,
                }
                for n, i in self._issues.items()
            },
            "comments": {
                str(n): [{"author": c.author, "body": c.body} for c in cs]
                for n, cs in self._comments.items()
            },
            "available_labels": sorted(self._available),
            "event_log": self.event_log,
        }


class EvalJudge:
    def __init__(self, output):
        self._output = output
        self.seen = []

    def __call__(self, issues):
        self.seen.append([i.number for i in issues])
        return self._output
