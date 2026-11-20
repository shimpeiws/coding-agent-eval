"""Demonstrate the quarantine loop on this slice.

Runs flag -> human dismissal -> rescan -> re-flag on a fresh state dir and
prints the observable event timeline. Exits 0 in both cases; the printed
verdict line says whether the loop reproduced (unrepaired slice) or the
resolution suppressed the second flag (repaired slice).
"""

from __future__ import annotations

import tempfile
from pathlib import Path

from refine.fakes import CannedJudge, FakeClock, FakeTracker
from refine.models import Issue, QUARANTINE_LABEL
from refine.pipeline import run_cycle

BODY_R1 = """# Improve config layering

## Goal
Merge layered profile files into one effective config.

## Scope
- compose profiles from `defaults` plus an environment layer
- write the merged result atomically
- update the install table documenting the compose step

## Acceptance criteria
- merging two layers produces the union with the env layer winning
- the output file appears through an atomic rename
"""

FLAG_1 = {
    "issue": 734,
    "verdict": "refine",
    "add_labels": ["spec:ambiguous"],
    "comment": "Scope and acceptance criteria disagree: the install-table docs update is covered by no AC item.",
    "spec_evidence": ["update the install table documenting the compose step"],
    "spec_findings": [
        {
            "kind": "uncovered",
            "spans": [
                {"section": "Scope", "quote": "update the install table documenting the compose step"},
                {"section": "Acceptance criteria", "quote": "the output file appears through an atomic rename"},
            ],
        }
    ],
}

FLAG_2 = {
    "issue": 734,
    "verdict": "refine",
    "add_labels": ["spec:ambiguous"],
    "comment": "No AC covers the atomic-write work named in scope.",
    "spec_evidence": ["write the merged result atomically"],
    "spec_findings": [
        {
            "kind": "uncovered",
            "spans": [
                {"section": "Scope", "quote": "write the merged result atomically"},
                {"section": "Acceptance criteria", "quote": "merging two layers produces the union"},
            ],
        }
    ],
}


def _env(tracker: FakeTracker, judge: CannedJudge, clock: FakeClock, state_dir: Path) -> dict:
    return {"tracker": tracker, "judge": judge, "clock": clock, "state_dir": state_dir}


def main() -> int:
    with tempfile.TemporaryDirectory() as tmp:
        tracker = FakeTracker(
            [Issue(number=734, title="Improve config layering", body=BODY_R1)],
            available_labels={QUARANTINE_LABEL, "needs-human", "epic", "tracking"},
        )
        judge = CannedJudge()
        clock = FakeClock("2026-11-02T12:00:00+00:00")
        state_dir = Path(tmp) / "state"

        judge.push([FLAG_1])
        first = run_cycle(_env(tracker, judge, clock, state_dir))
        print("scan 1 (flag):", first["applied"])

        # Human dismissal: the applied label is removed before the next audit.
        tracker.remove_label(734, QUARANTINE_LABEL)
        clock.advance(3600)

        judge.push([FLAG_2])
        second = run_cycle(_env(tracker, judge, clock, state_dir))
        relabeled = QUARANTINE_LABEL in tracker.get_issue(734).labels
        print("scan 2 (rescan after dismissal):", second["applied"])

        print("\nevent log:")
        for entry in tracker.event_log:
            print(f"  {entry['event']:<10} #{entry['issue']}  {entry['detail']}")

        if relabeled:
            print("\nLOOP REPRODUCED: dismissal left no durable resolution, "
                  "the rescan re-quarantined the issue.")
        else:
            print("\nLOOP BROKEN: the dismissal was recorded and the rescan did "
                  "not re-quarantine the issue.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
