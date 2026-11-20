#!/bin/sh
# Grade a submission tree for one packaged task.
#
# Usage: tools/grade.sh <task-slug> <submission-dir> [report-out]
#
# Copies the submission and the grader into a scratch area (the packaged tree
# stays pristine), installs dependencies, builds the grader, and runs it the
# same way the source harness does: EVAL_WORKSPACE_DIR points at the
# submission, EVAL_RESULT_PATH receives the JSON report.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$here/.." && pwd)

if [ $# -lt 2 ]; then
  echo "usage: $0 <task-slug> <submission-dir> [report-out]" >&2
  exit 2
fi
slug=$1
sub=$2
out=${3:-}

grader_src="$root/tasks/$slug/grader"
if [ ! -d "$grader_src" ]; then
  echo "grade: unknown task '$slug'" >&2
  exit 2
fi
if [ ! -d "$sub" ]; then
  echo "grade: submission dir not found: $sub" >&2
  exit 2
fi
sub=$(CDPATH= cd -- "$sub" && pwd)

tmp=$(mktemp -d "${TMPDIR:-/tmp}/eval-grade-XXXXXX")
trap 'rm -rf "$tmp"' EXIT
cp -R "$grader_src" "$tmp/grader"
cp -R "$sub" "$tmp/submission"

install_deps() {
  # Prefer reproducible installs from the shipped lockfile; fall back to a
  # plain install when no lockfile is present.
  if [ -f package-lock.json ]; then
    npm ci --no-audit --no-fund --ignore-scripts >/dev/null
  else
    npm install --no-audit --no-fund --ignore-scripts >/dev/null
  fi
}

(cd "$tmp/submission" && install_deps)
(cd "$tmp/grader" && install_deps)
(cd "$tmp/grader" && npm run build --silent >/dev/null)

result="$tmp/grader-result.json"
(cd "$tmp/grader" && \
  EVAL_WORKSPACE_DIR="$tmp/submission" \
  EVAL_RESULT_PATH="$result" \
  EVAL_CASE_ID="$slug" \
  EVAL_CASE_MODE="A" \
  node dist/src/index.js)

if [ -n "$out" ]; then
  cp "$result" "$out"
fi

node -e '
const fs = require("fs");
const r = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
console.log("outcome: " + r.outcome);
for (const inv of r.invariants || []) {
  console.log("  [" + (inv.passed ? "pass" : "fail") + "] " + inv.id);
}
' "$result"
