"""Extract allowlisted metadata and event counts without executing trial code."""
import argparse
import collections
import hashlib
import json
import pathlib
import re

CHECK_COMMAND = re.compile(
    r"npm\s+(?:test|run\s+(?:build|lint|typecheck|test[^\s;&|]*))"
    r"|python(?:3(?:\.\d+)?)?\s+-m\s+unittest"
)
REQUIRED_BATCHES = {
    "pilot-12-codex", "pilot-3-ird-codex", "claude-opus-5-5",
    "discovery-18", "discovery-12", "frontier-18",
}
USAGE_KEYS = (
    "observed", "input_tokens", "output_tokens", "cache_write_input_tokens",
    "cache_read_input_tokens", "reasoning_output_tokens", "dropped_aliases",
)
ERROR_PATTERNS = {
    "typescript": r"error TS\d+",
    "assertion_test": r"AssertionError|not ok |FAIL:|FAILED \(",
    "missing_module_or_file": r"Cannot find module|ENOENT|No such file|ModuleNotFoundError",
    "missing_script": r"Missing script",
    "permission": r"Operation not permitted|Permission denied",
}


def require(condition, detail):
    if not condition:
        raise SystemExit(detail)


def select(value, keys):
    return {key: value[key] for key in keys if key in value}


def load(path):
    return json.loads(path.read_text())


def digest(path):
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def read_events(stdout):
    events = []
    for line in stdout.read_text().splitlines():
        try:
            events.append(json.loads(line))
        except json.JSONDecodeError:
            pass
    return events


def observations(events, runtime):
    if runtime != "codex":
        result = events[-1] if events else {}
        denials = result.get("permission_denials", [])
        return {
            "history": "single-result-record-only",
            "jsonl_records": len(events),
            "permission_denials": len(denials),
            "denied_check_requests": sum(
                bool(CHECK_COMMAND.search(x.get("tool_input", {}).get("command", "")))
                for x in denials
            ),
            "command_events_completed": None,
            "file_change_events_completed": None,
            "check_command_events": None,
            "nonzero_check_command_events": None,
            "edit_repair_cycles": None,
        }
    items = [
        event["item"] for event in events
        if event.get("type") == "item.completed" and "item" in event
    ]
    commands = [item for item in items if item["type"] == "command_execution"]
    changes = [item for item in items if item["type"] == "file_change"]
    checks = [item for item in commands if CHECK_COMMAND.search(item.get("command", ""))]
    failed = [
        (index, item) for index, item in enumerate(items)
        if item["type"] == "command_execution"
        and CHECK_COMMAND.search(item.get("command", ""))
        and item.get("exit_code") not in (None, 0)
    ]
    signatures = []
    for index, item in failed:
        output = item.get("aggregated_output", "")
        signatures.append({
            "preceding_file_change_events": sum(
                x["type"] == "file_change" for x in items[:index]
            ),
            "typescript_codes": dict(collections.Counter(re.findall(r"error (TS\d+)", output))),
            "diagnostic_classes": [
                name for name, pattern in ERROR_PATTERNS.items() if re.search(pattern, output)
            ],
        })
    return {
        "history": "command-and-file-change-events",
        "jsonl_records": len(events),
        "command_events_completed": len(commands),
        "file_change_events_completed": len(changes),
        "nonzero_command_events": sum(x.get("exit_code") not in (None, 0) for x in commands),
        "check_command_events": len(checks),
        "nonzero_check_command_events": len(failed),
        "nonzero_check_events_followed_by_edit": sum(
            any(x["type"] == "file_change" for x in items[index + 1:])
            for index, _ in failed
        ),
        "successful_check_command_events": sum(x.get("exit_code") == 0 for x in checks),
        "nonzero_check_diagnostic_signatures": signatures,
        "edit_repair_cycles": None,
    }


def extract(batch, path):
    trial = load(path)
    request = load(path.with_name("request.json"))
    manifest = load(path.with_name("evidence-manifest.json"))
    realized = trial["realized"]
    runtime = realized["runtime"]["id"]
    run = path.parent / "project/.yuurei/runs" / realized["yuurei_run_id"]
    stdout = run / "stdout.log"
    trace = run / "trace.json"
    arm = "frontier-b" if runtime == "codex" else "opus-5-5"
    repetition = int(re.search(r"-r(\d+)", trial["trial_id"]).group(1))
    invalid = path.parent.parent.name == "invalid-attempts"
    grades = []
    for grade in trial["grades"]:
        report = path.parent / grade["report_file"]
        require(digest(report) == manifest["files"][grade["report_file"]]["sha256"],
                grade["report_file"])
        require(grade["submission_digest"] == trial["submission"]["digest"],
                "grade submission digest")
        entry = select(grade, ("seq", "outcome", "grader_tree_digest", "submission_digest"))
        entry["invariants"] = [select(x, ("id", "passed")) for x in grade["invariants"]]
        entry["report_sha256"] = digest(report)
        grades.append(entry)
    for artifact in (stdout, trace):
        relative = str(artifact.relative_to(path.parent))
        require(digest(artifact) == manifest["files"][relative]["sha256"], relative)
    usage = select(trial["usage"], USAGE_KEYS)
    return {
        "batch": batch, "case": trial["case"], "arm": arm,
        "trial_label": trial["label"],
        "slot_id": f"{batch}/{trial['case']}/{arm}/r{repetition}",
        "attempt": 2 if trial["trial_id"].endswith("-b") else 1,
        "classification": "invalid-provider-usage-limit" if invalid else "judged",
        "case_tree_digest": request["case"]["case_tree_digest"],
        "seed": select(request["seed"], ("commit", "files_digest", "file_count")),
        "config_digest": request["config_digest"],
        "runtime": select(realized["runtime"], ("id", "version")),
        "model": select(realized["model"], ("requested", "resolved", "resolved_reason", "fallback")),
        "isolation": select(realized["isolation"], ("strategy", "verified")),
        "versions": select(request["versions"], ("node", "npm", "yuurei", "runtime_cli")),
        "transcript_capture": {"result_recorded": trial["transcript"]["result_recorded"],
                               "truncated_path_count": len(trial["transcript"]["truncated_paths"])},
        "trial_record_sha256": digest(path), "stdout_sha256": digest(stdout),
        "trace_sha256": digest(trace),
        "duration_ms": realized["execution"]["duration_ms"],
        "timed_out": realized["execution"]["timed_out"],
        "usage": usage,
        "cost": select(trial["cost"], ("kind", "amount", "currency", "source", "estimate")),
        "task_digest": realized["task_digest"],
        "baseline_digest": realized["baseline_materialized_digest"],
        "submission_digest": trial["submission"]["digest"], "grades": grades,
        "evidence_hash_checks": "grade reports/stdout/trace match evidence-manifest",
        "trace_observations": observations(read_events(stdout), runtime),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--batch-root", action="append", required=True, metavar="BATCH=LOCAL_ROOT")
    parser.add_argument("--out", required=True, type=pathlib.Path)
    args = parser.parse_args()
    batch_names = [value.split("=", 1)[0] for value in args.batch_root]
    if len(batch_names) != len(REQUIRED_BATCHES) or set(batch_names) != REQUIRED_BATCHES:
        parser.error("Provide each of the six measured batch names exactly once")
    rows = []
    for value in args.batch_root:
        batch, root = value.split("=", 1)
        root = pathlib.Path(root)
        paths = list((root / "trials").glob("*/trial.json"))
        paths += list((root / "invalid-attempts").glob("*/trial.json"))
        rows.extend(extract(batch, path) for path in sorted(paths))
    require(len({row["trial_label"] for row in rows}) == len(rows),
            "duplicate trial labels")
    judged = [row for row in rows if row["classification"] == "judged"]
    cells = collections.Counter((row["case"], row["arm"]) for row in judged)
    require(len(judged) == 78 and len(rows) == 80, "judged/total counts")
    require(len(cells) == 26 and set(cells.values()) == {3}, "case/arm cells")
    require(len({row["case"] for row in judged}) == 13, "case count")
    result = {
        "schema_version": 1,
        "counts": {"judged": len(judged), "invalid": len(rows) - len(judged),
                   "cases": len({row["case"] for row in judged})},
        "method": "Read stdout events, never final code. Check regex recognizes npm test, npm run build/lint/typecheck/test*, python -m unittest. Counts are command events, not individual checks; combined command exits do not identify failing subcommands. Shell writes are not file_change events. Nonzero events followed by edits are temporal observations, not identified repair cycles. Claude result JSON cannot supply a trajectory. Diagnostic classes use literal output patterns and do not establish root causes.",
        "trials": rows,
    }
    text = json.dumps(result, indent=2) + "\n"
    for forbidden in ("/Users/", "/private/", "/tmp/", "tool_input", "sk-ant-"):
        require(forbidden not in text, f"forbidden content in output: {forbidden}")
    args.out.write_text(text)
    print(json.dumps(result["counts"]))


if __name__ == "__main__":
    main()
