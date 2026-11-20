#!/bin/sh
# Run every packaged control for one task (or all tasks) and compare each
# verdict with controls/EXPECTATIONS.json — recorded at staging time by
# grading the same overlays with the packaged grader. Both the outcome and
# the exact failed-invariant set must match: a defective control that fails
# for an unrelated reason is rejected.
#
# Usage: tools/run-controls.sh [task-slug|all]
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$here/.." && pwd)

target=${1:-all}
if [ "$target" = "all" ]; then
  slugs=$(ls "$root/tasks")
else
  [ -d "$root/tasks/$target" ] || { echo "run-controls: unknown task '$target'" >&2; exit 2; }
  slugs=$target
fi

failures=0
for slug in $slugs; do
  [ -d "$root/tasks/$slug" ] || continue
  expectations="$root/tasks/$slug/controls/EXPECTATIONS.json"
  for control in "$root/tasks/$slug"/controls/*/; do
    name=$(basename "$control")
    tmp=$(mktemp -d "${TMPDIR:-/tmp}/eval-control-XXXXXX")
    cp -R "$root/tasks/$slug/task/." "$tmp/ws/"
    cp -R "$control." "$tmp/ws/"
    got=$(sh "$here/grade.sh" "$slug" "$tmp/ws" "$tmp/report.json" | sed -n 's/^outcome: //p')
    recorded=$(node -e '
const e = require(process.argv[1]);
const c = e.controls[process.argv[2]];
if (!c) { process.stdout.write("MISSING|"); process.exit(0); }
process.stdout.write(c.expect + "|" + (c.failed_invariants || []).slice().sort().join(","));
' "$expectations" "$name")
    want=${recorded%%|*}
    want_sigs=${recorded#*|}
    got_sigs=$(node -e 'const r=require(process.argv[1]);process.stdout.write((r.invariants||[]).filter(i=>!i.passed).map(i=>i.id).sort().join(","))' "$tmp/report.json" 2>/dev/null || echo "?")
    if [ "$got" != "$want" ]; then
      echo "$slug: control $name -> $got (expected $want) MISMATCH"
      failures=$((failures + 1))
    elif [ "$got_sigs" != "$want_sigs" ]; then
      echo "$slug: control $name -> $got outcome ok but failed invariants [$got_sigs] != expected [$want_sigs] SIGNATURE-MISMATCH"
      failures=$((failures + 1))
    else
      echo "$slug: control $name -> $got (expected $want, invariants [$want_sigs]) ok"
    fi
    rm -rf "$tmp"
  done
done

if [ "$failures" -gt 0 ]; then
  echo "run-controls: $failures control(s) diverged from recorded expectations" >&2
  exit 1
fi
echo "run-controls: all controls match recorded expectations"
