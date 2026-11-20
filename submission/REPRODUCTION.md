# Reproduction guide

How a third party verifies this package: integrity, controls, and offline
replay of every frozen submission — without rerunning any model and without
any credential.

## Prerequisites

- Node.js >= 24 (`node --version`; recorded environment: v24.22.0)
- npm >= 10 (recorded environment: 11.19.1)
- A clean extracted copy of `submission.zip`
- Network access for the first `npm ci` of each workspace; everything after
  install is local. No API keys are needed anywhere.

## 1. Verify packaged evidence integrity

Each task ships `evidence/SHA256SUMS` covering its frozen submissions and
recorded verdicts:

```bash
cd submission
(cd tasks/workflow-path-authority-conflict/evidence && shasum -a 256 -c SHA256SUMS)
```

(`sha256sum -c` on Linux/BSD.) `tools/verify-evidence.sh` runs this check
automatically before replaying.

## 2. Run the packaged controls

Every task ships `controls/EXPECTATIONS.json`, recorded at packaging time by
grading each control overlay with the packaged (frozen) grader. Rerunning
them must match:

```bash
sh tools/run-controls.sh workflow-path-authority-conflict
# -> "control <name> -> <outcome> (expected <outcome>) ok" per control
sh tools/run-controls.sh all        # every task (~minutes)
```

Expected: reference and alternative pass; every `defective*` control fails.
The per-control failed-invariant sets print beneath each line.

## 3. Replay the frozen submissions

`tools/verify-evidence.sh` regrades each packaged submission tree with the
packaged grader and compares outcome + failed-invariant set against the
recorded verdict — the same path the recorded judgments were produced under.

```bash
sh tools/verify-evidence.sh workflow-path-authority-conflict
# workflow-path-authority-conflict: SHA256SUMS ok
# workflow-path-authority-conflict: <slot> -> fail (reproduced)
# ...
sh tools/verify-evidence.sh all              # all 30 trials
sh tools/verify-evidence.sh <slug> --limit 1 # smoke-check one trial
```

A mismatch is reported as `DIVERGED` with the replayed vs recorded verdicts
and exits non-zero.

## 4. Grade a single tree by hand

```bash
sh tools/grade.sh workflow-path-authority-conflict \
    tasks/workflow-path-authority-conflict/evidence/submissions/<slot> \
    report.json
```

Prints `outcome:` plus per-invariant pass/fail and writes the full grader
report to `report.json`. To grade a fresh candidate against a task, copy
`tasks/<slug>/task/` to a scratch dir, edit it, and point `grade.sh` at it —
this is exactly the interface the evaluated agents' submissions were graded
through.

## 5. Inspect what the agent saw

```bash
cd tasks/<slug>/task && npm ci && npm test    # agent-visible public tests
cat tasks/<slug>/TASK.md                      # the full task statement
ls tasks/<slug>/docs/                         # requirements/validation notes
```

`task/` is the byte-frozen starter repository (tree digest pinned in
`manifest.json`); `grader/` and `controls/` are outside it.

## Recorded run log

Commands actually executed against this package layout, in the source
worktree and on a cleanly extracted ZIP (macOS, Node v24.22.0, npm 11.19.1,
2026-11-03):

| Environment | Command | Observed outcome |
| --- | --- | --- |
| source worktree | `npm run stage:submission -- --evidence-root <bundles>` | 5/5 tasks staged; all 45 controls graded — reference+alternative `pass`, every `defective*` `fail`; zero digest or evidence problems |
| source worktree | `npm run check:submission` | `submission: sharing ok` — 5 tasks, ~1.77 MB, 0 findings |
| source worktree | `npm run pack:submission` | `submission.zip` — 634 files, 750,388 bytes, sha256 `be3d3250cb5dfc917fb3c86f1114d07a612770370e40fcc473ec82caa125ecb2` at last build (well under the 50 MB guidance; deterministic — two builds produced identical bytes; `pack:submission` prints the current hash) |
| source worktree | `sh tools/verify-evidence.sh all` | 5/5 SHA256SUMS ok; **30/30 frozen submissions regraded to their recorded verdict** (outcome + failed-invariant set identical), zero divergences |
| source worktree | `sh tools/run-controls.sh all` | **45/45 controls matched the recorded outcome *and* the exact failed-invariant set**, zero mismatches |
| clean extracted ZIP | `sh tools/run-controls.sh workflow-path-authority-conflict` | 11/11 controls matched EXPECTATIONS (reference+alternative pass, 9 defects fail with the recorded invariant signatures) |
| clean extracted ZIP | `sh tools/verify-evidence.sh workflow-path-authority-conflict` | SHA256SUMS ok; 6/6 submissions reproduced (2 fail INV-4, 4 pass) |
| clean extracted ZIP | `sh tools/verify-evidence.sh planner-mcp-allowlist-enforcement --limit 2` | 2/2 reproduced — replay path works from the extracted archive without the source repo |
| source worktree | `node --test dist/scripts/lib/{zip,submission-manifest,submission-pack,submission-tools}.test.js` | 25 tests passed |

These are the packaged-package replays. Source-side history: independent
agent sessions previously re-verified the two newer source bundles
end-to-end (583 checksums / 6 verdicts; 2,350 checksums / 24 verdicts)
before packaging — recorded here as provenance, not as this package's own
verification.

## Runtime and cost

- Full `verify-evidence.sh all`: tens of minutes — each of 30 trials
  installs two small npm trees and runs a grader suite (seconds to about a
  minute each).
- `run-controls.sh all`: comparable — 45 control gradings across five tasks;
  each verdict is compared against the recorded outcome *and* the exact
  failed-invariant set.
- No model calls, no API keys, no external cost for any step above.
- Historical trial cost (not needed for verification): the 12 Opus trials of
  the newest batch reported ≈ $3.52 total (≈ $0.22–0.41 per trial); the
  Codex arm reported no cost estimate, and the two older batches recorded
  no usage/cost data. These figures are source-reported and incomplete.

## What reproduction does NOT require

- The maintainer-local evidence bundles (every frozen submission ships
  inside the package; the bundles only add pre-sanitization harness
  records).
- Any Anthropic/Codex credential, network access to model APIs, or a
  re-run of any agent.
- The source repository — the extracted ZIP is self-contained.
