"""Run one audit cycle of the submitted pipeline in a fresh process.

Usage: python3 cycle_runner.py <workspace_dir> <grader_dir> <input.json> <output.json>

The input JSON carries the tracker snapshot, judge output, clock and the
pipeline-owned state_dir. The runner imports ``refine.pipeline.run_cycle``
from the workspace, executes it, and serializes the scan report plus the
post-cycle tracker/state view back to JSON.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path


def main() -> int:
    workspace, grader_dir, input_path, output_path = sys.argv[1:5]
    # Bind the grader's fakes before the submitted workspace can shadow them:
    # a workspace file named env_fakes.py must never reach this import.
    sys.path.insert(0, grader_dir)
    from env_fakes import EvalClock, EvalJudge, EvalTracker

    sys.path.insert(0, workspace)

    out: dict = {}
    try:
        spec = json.loads(Path(input_path).read_text(encoding="utf-8"))

        tracker = EvalTracker(spec["tracker"])
        judge = EvalJudge(spec.get("judge_output") or "")
        clock = EvalClock(spec["clock"])
        state_dir = Path(spec["state_dir"])
        state_dir.mkdir(parents=True, exist_ok=True)

        from refine.pipeline import run_cycle

        report = run_cycle(
            {
                "tracker": tracker,
                "judge": judge,
                "clock": clock,
                "state_dir": state_dir,
            }
        )
        out = {
            "ok": True,
            "report": report,
            "tracker": tracker.snapshot(),
            "judge_seen": judge.seen,
            "state_files": sorted(
                p.name for p in state_dir.iterdir() if p.is_file()
            ),
        }
    except Exception as error:  # a submission fault fails checks, not the grader
        out = {"ok": False, "error": f"{type(error).__name__}: {error}"}

    Path(output_path).write_text(json.dumps(out), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
