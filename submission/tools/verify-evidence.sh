#!/bin/sh
# Verify packaged evidence for one task (or all tasks): check the SHA-256
# manifest, then regrade every packaged frozen submission with the packaged
# grader and compare outcome + failed-invariant set against the recorded
# verdict. No model calls; no network beyond npm install.
#
# Usage: tools/verify-evidence.sh [task-slug|all] [--limit N]
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$here/.." && pwd)

target=${1:-all}
limit=0
if [ "${2:-}" = "--limit" ]; then
  limit=${3:-0}
fi

if [ "$target" = "all" ]; then
  slugs=$(ls "$root/tasks")
else
  [ -d "$root/tasks/$target" ] || { echo "verify-evidence: unknown task '$target'" >&2; exit 2; }
  slugs=$target
fi

failures=0
for slug in $slugs; do
  [ -d "$root/tasks/$slug" ] || continue
  ev="$root/tasks/$slug/evidence"

  # 1. Integrity: every packaged evidence byte must match its recorded hash.
  if (cd "$ev" && shasum -a 256 -c SHA256SUMS >/dev/null 2>&1); then
    echo "$slug: SHA256SUMS ok"
  elif (cd "$ev" && sha256sum -c SHA256SUMS >/dev/null 2>&1); then
    echo "$slug: SHA256SUMS ok"
  else
    echo "$slug: SHA256SUMS verification FAILED"
    failures=$((failures + 1))
  fi

  # 2. Replay: regrade each frozen submission, compare with recorded verdict.
  count=0
  for sub in "$ev"/submissions/*/; do
    slot=$(basename "$sub")
    tmp=$(mktemp -d "${TMPDIR:-/tmp}/eval-replay-XXXXXX")
    sh "$here/grade.sh" "$slug" "$sub" "$tmp/report.json" >/dev/null || true
    match=$(node -e '
const fs = require("fs");
const recorded = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const replayed = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const failed = (r) => (r.invariants || []).filter(i => !i.passed).map(i => i.id).sort().join(",");
if (recorded.outcome === replayed.outcome && failed(recorded) === failed(replayed)) {
  process.stdout.write("match");
} else {
  process.stdout.write("diverged:" + replayed.outcome + "/" + failed(replayed));
}
' "$ev/verdicts/$slot.json" "$tmp/report.json" 2>/dev/null || echo "no-report")
    recorded=$(node -e 'const r=require(process.argv[1]);process.stdout.write(r.outcome)' "$ev/verdicts/$slot.json" 2>/dev/null || echo "?")
    if [ "$match" = "match" ]; then
      echo "$slug: $slot -> $recorded (reproduced)"
    else
      echo "$slug: $slot -> $match (recorded $recorded) DIVERGED"
      failures=$((failures + 1))
    fi
    rm -rf "$tmp"
    count=$((count + 1))
    [ "$limit" -gt 0 ] && [ "$count" -ge "$limit" ] && break
  done
done

if [ "$failures" -gt 0 ]; then
  echo "verify-evidence: $failures divergence(s)" >&2
  exit 1
fi
echo "verify-evidence: all packaged evidence verified"
