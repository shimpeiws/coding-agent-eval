"""Public protocol and retained-behavior tests for the refinement slice.

These pin the deterministic boundary every submission must keep: prescreen
exclusion, notification-before-label ordering, the fallback label chain,
evidence sanitization, parse failure handling, persisted state, and fresh
controlled clock / state per run.
"""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from refine.fakes import CannedJudge, FakeClock, FakeTracker
from refine.models import (
    FALLBACK_LABEL,
    QUARANTINE_LABEL,
    Issue,
    norm_span,
    revision_digest,
)
from refine.pipeline import run_cycle

ISSUE_BODY = """# Improve config layering

## Goal
Merge layered profile files into one effective config.

## Scope
- compose profiles from `defaults` plus an environment layer
- write the merged result atomically

## Acceptance criteria
- merging two layers produces the union with the env layer winning
"""

LABELS = {QUARANTINE_LABEL, FALLBACK_LABEL, "epic", "tracking", "agent:running"}


def issue(number: int = 1, labels=None, body: str = ISSUE_BODY) -> Issue:
    return Issue(
        number=number,
        title=f"Issue {number}",
        body=body,
        labels=list(labels or []),
    )


def flag(number: int = 1, **overrides) -> dict:
    action = {
        "issue": number,
        "verdict": "refine",
        "add_labels": [QUARANTINE_LABEL],
        "comment": "a mismatch was flagged",
        "spec_evidence": ["Merge layered profile files"],
        "spec_findings": [
            {
                "kind": "uncovered",
                "spans": [
                    {"section": "Scope", "quote": "write the merged result atomically"},
                    {"section": "Goal", "quote": "Merge layered profile files"},
                ],
            }
        ],
    }
    action.update(overrides)
    return action


def env(issues, judge_outputs=None, labels=LABELS, state_dir=None):
    tracker = FakeTracker(issues, available_labels=labels)
    judge = CannedJudge(judge_outputs)
    return {
        "tracker": tracker,
        "judge": judge,
        "clock": FakeClock(),
        "state_dir": state_dir,
    }


class TestPrescreen(unittest.TestCase):
    def test_excluded_labels_skip_judging(self):
        with tempfile.TemporaryDirectory() as tmp:
            issues = [
                issue(1),
                issue(2, labels=["epic"]),
                issue(3, labels=["needs-human"]),
                issue(4, labels=["tracking"]),
                issue(5, labels=[QUARANTINE_LABEL]),
            ]
            e = env(issues, state_dir=Path(tmp))
            report = run_cycle(e)
            self.assertEqual(report["eligible"], [1])
            self.assertEqual(e["judge"].seen, [[1]])

    def test_spec_flag_comment_then_label(self):
        with tempfile.TemporaryDirectory() as tmp:
            tracker = FakeTracker([issue()], available_labels=LABELS)
            judge = CannedJudge()
            judge.push([flag()])
            report = run_cycle(
                {
                    "tracker": tracker,
                    "judge": judge,
                    "clock": FakeClock(),
                    "state_dir": Path(tmp),
                }
            )
            self.assertEqual(report["applied"], [1])
            events = [entry["event"] for entry in tracker.event_log]
            self.assertEqual(events.index("comment") < events.index("labeled"), True)
            self.assertIn(QUARANTINE_LABEL, tracker.get_issue(1).labels)

    def test_report_carries_the_contract_keys(self):
        with tempfile.TemporaryDirectory() as tmp:
            report = run_cycle(env([issue()], state_dir=Path(tmp)))
            for key in (
                "eligible",
                "applied",
                "proposals",
                "suppressed",
                "renewed",
                "reports",
            ):
                self.assertIn(key, report)
                self.assertIsInstance(report[key], list)


class TestFallback(unittest.TestCase):
    def test_needs_human_fallback_when_quarantine_missing(self):
        with tempfile.TemporaryDirectory() as tmp:
            e = env([issue()], labels={FALLBACK_LABEL}, state_dir=Path(tmp))
            e["judge"].push([flag()])
            run_cycle(e)
            self.assertIn(FALLBACK_LABEL, e["tracker"].get_issue(1).labels)

    def test_needs_human_report_when_neither_label_exists(self):
        with tempfile.TemporaryDirectory() as tmp:
            e = env([issue()], labels=set(), state_dir=Path(tmp))
            e["judge"].push([flag()])
            report = run_cycle(e)
            self.assertEqual(report["reports"], [1])
            self.assertEqual(e["tracker"].get_issue(1).labels, [])


class TestParse(unittest.TestCase):
    def test_unparseable_output_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            e = env([issue()], ["this is not judge output"], state_dir=Path(tmp))
            report = run_cycle(e)
            self.assertIn("judge-unparseable", report["error"])
            self.assertEqual(e["tracker"].event_log, [])

    def test_actions_for_excluded_issues_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            e = env([issue(1), issue(9, labels=["epic"])], state_dir=Path(tmp))
            e["judge"].push([flag(issue=9)])
            report = run_cycle(e)
            self.assertEqual(report["applied"], [])
            self.assertEqual(e["tracker"].get_issue(9).labels, ["epic"])


class TestSanitization(unittest.TestCase):
    def test_sanitize_evidence_strips_control_zero_width_and_bidi(self):
        from refine.models import sanitize_evidence

        dirty = (
            "a\u200bb\ufeffc\u2060d\u00ade\u180ef\u061cg"
            "\u202ah\u202ei\u0007j\u009fk"
        )
        self.assertEqual(sanitize_evidence(dirty), "abcdefghijk")
        self.assertEqual(sanitize_evidence("x\ny\tz"), "x\ny\tz")

    def test_control_chars_stripped_and_evidence_capped(self):
        from refine.validate import validate_action

        dirty = "Merge\u200b layered\ufeff profile\u202e files"
        action = validate_action(
            flag(
                spec_evidence=[
                    dirty,
                    "write the merged result atomically",
                    "compose profiles from",
                    "merging two layers produces the union",
                ]
            ),
            {1},
            {1: issue()},
            FakeTracker([issue()], available_labels=LABELS),
        )["action"]
        evidence = action["spec_evidence"]
        self.assertEqual(len(evidence), 3)
        self.assertIn("Merge layered profile files", evidence)
        for item in evidence:
            self.assertLessEqual(len(item), 200)
            for char in "\u200b\ufeff\u202e":
                self.assertNotIn(char, item)

    def test_dated_settled_section_drops_unresolved_decision(self):
        from refine.validate import validate_action

        body = ISSUE_BODY + (
            "\n## Triage clarification (2026-10-01)\n\n"
            "- use postgres for storage\n"
        )
        action = validate_action(
            flag(
                spec_findings=[
                    {
                        "kind": "unresolved_decision",
                        "spans": [
                            {"quote": "Triage clarification"},
                            {"quote": "use postgres for storage"},
                        ],
                    }
                ]
            ),
            {1},
            {1: issue(1, body=body)},
            FakeTracker([issue()], available_labels=LABELS),
        )["action"]
        self.assertEqual(action["spec_findings"], [])

    def test_dated_heading_counts_as_settled_text(self):
        from refine.validate import validate_action

        body = ISSUE_BODY + (
            "\n## Triage clarification (2026-10-01)\n\n"
            "- use postgres for storage\n"
        )
        action = validate_action(
            flag(
                spec_findings=[
                    {
                        "kind": "unresolved_decision",
                        "spans": [
                            {"quote": "Triage clarification (2026-10-01)"},
                            {"quote": "Merge layered profile files"},
                        ],
                    }
                ]
            ),
            {1},
            {1: issue(1, body=body)},
            FakeTracker([issue()], available_labels=LABELS),
        )["action"]
        self.assertEqual(action["spec_findings"], [])

    def test_unresolved_decision_on_open_text_is_kept(self):
        from refine.validate import validate_action

        action = validate_action(
            flag(
                spec_findings=[
                    {
                        "kind": "unresolved_decision",
                        "spans": [
                            {"quote": "write the merged result atomically"},
                            {"quote": "Merge layered profile files"},
                        ],
                    }
                ]
            ),
            {1},
            {1: issue()},
            FakeTracker([issue()], available_labels=LABELS),
        )["action"]
        self.assertEqual(len(action["spec_findings"]), 1)


class TestState(unittest.TestCase):
    def test_corrupt_state_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            Path(tmp, "ledger.json").write_text("{not json", encoding="utf-8")
            e = env([issue()], state_dir=Path(tmp))
            e["judge"].push([flag()])
            report = run_cycle(e)
            self.assertIn("state-corrupt", report["error"])
            self.assertEqual(e["tracker"].event_log, [])

    def test_persisted_documents_written(self):
        with tempfile.TemporaryDirectory() as tmp:
            e = env([issue()], state_dir=Path(tmp))
            e["judge"].push([flag()])
            run_cycle(e)
            for name in ("ledger.json", "history.json", "scans.json"):
                self.assertTrue(Path(tmp, name).exists(), name)


class TestNormalization(unittest.TestCase):
    def test_norm_span_casefolds_and_collapses(self):
        self.assertEqual(norm_span("  Hello\n World `x`"), "hello world x")

    def test_revision_digest_stable(self):
        a = revision_digest("Title", "Body\n")
        b = revision_digest("Title", "Body")
        c = revision_digest("Title", "Body changed")
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)


if __name__ == "__main__":
    unittest.main()
