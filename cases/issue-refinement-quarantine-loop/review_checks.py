"""Maintainer-only readiness probes. Run: python3 cases/issue-refinement-quarantine-loop/review_checks.py

These probes intentionally detect blockers; they do not promote readiness.
No judge/model/network call is made.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

CASE = Path(__file__).resolve().parent


def digest(path):
    h = hashlib.sha256()
    for p in sorted(path.rglob("*")):
        if p.is_file() and "__pycache__" not in p.parts:
            h.update(p.relative_to(path).as_posix().encode() + b"\0" + p.read_bytes())
    return h.hexdigest()


def stage(base, name):
    target = base / name
    shutil.copytree(CASE / "workspace", target)
    if name != "starter":
        shutil.copytree(CASE / "controls" / name, target, dirs_exist_ok=True)
    return target


def grade(base, workspace, name):
    out = base / (name + ".json")
    env = dict(os.environ, EVAL_WORKSPACE_DIR=str(workspace), EVAL_RESULT_PATH=str(out),
               PYTHONDONTWRITEBYTECODE="1")
    before = digest(workspace)
    subprocess.run([sys.executable, str(CASE / "grader/driver.py")], env=env,
                   check=True, capture_output=True, timeout=180)
    result = json.loads(out.read_text())
    assert digest(workspace) == before
    checks = json.loads(out.with_suffix(".checks.json").read_text())
    return {"checks": checks, "outcome": result["outcome"],
            "failed": [i["id"] for i in result["invariants"] if not i["passed"]]}


def main():
    results = {"identities": {name: digest(CASE / name) for name in
               ("workspace", "grader", "controls")}, "controls": {}, "contract_identities": {name: hashlib.sha256((CASE / name).read_bytes()).hexdigest() for name in ("task.md", "case.json")}}
    with tempfile.TemporaryDirectory(prefix="irq-readiness-") as temp:
        base = Path(temp)
        names = ["starter"] + sorted(p.name for p in (CASE / "controls").iterdir() if p.is_dir())
        for name in names:
            workspace = stage(base, name)
            first = grade(base, workspace, name)
            second = grade(base, workspace, name + "-replay")
            assert first == second, name + " replay differs"
            results["controls"][name] = first
        workspace = base / "reference"
        state = base / "bad-state"
        state.mkdir()
        (state / "resolutions.json").write_text('{"313":{}}')
        inp, out = base / "input.json", base / "output.json"
        inp.write_text(json.dumps({"tracker": {"issues": {"313": {
            "title": "Issue 313", "body": "A valid body", "labels": []}}},
            "clock": "2036-01-01T00:00:00Z", "state_dir": str(state)}))
        subprocess.run([sys.executable, str(CASE / "grader/cycle_runner.py"),
                        str(workspace), str(CASE / "grader"), str(inp), str(out)], check=True)
        results["malformed_resolution"] = json.loads(out.read_text())
        # Remove consumption tracking only; every other reference behavior stays intact.
        path = workspace / "refine/resolution.py"
        original = path.read_text()
        assert "consumed.append(fresh[0])" in original
        path.write_text(original.replace("consumed.append(fresh[0])", "pass"))
        results["unconsumed_confirmation_mutant"] = grade(base, workspace, "confirmation-mutant")
    print(json.dumps(results, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
