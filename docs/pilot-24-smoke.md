# pilot-24 integration smoke — issue #27

Sanitized smoke record for the real-model validation run on
`completed-run-adoption` through the `frontier-b` arm. Host paths are
masked (`<repo>`, `<path>`); the raw records live under
`out/experiments/pilot-24/smoke/` (gitignored retention).

## Tool versions and identities

| identity | value |
| --- | --- |
| node | v24.22.0 |
| npm | 11.19.1 |
| yuurei | yuurei/1.3.0 darwin-arm64 |
| runtime CLI | codex-cli 0.165.0 |
| arm | `frontier-b` (codex / `gpt-6-sol`, auth-file bridge) |
| arm digest (a1–a2, `gpt-5.1-codex` era) | `sha256:60b13c62…` |
| arm digest (a3, `gpt-6-sol`) | `sha256:e5492586…` |
| experiment config digest (a3) | `sha256:4cec335c…` |
| derived trial-config digest (a3) | `sha256:376c45a8…` |
| case tree digest | `sha256:03b3cabd…` |
| grader tree digest | `sha256:115e9cc9…` |
| task sha256 | `sha256:a817f52d…` |

Config drift flags on the retained reports are `false` for every
attempt — each attempt's sidecar pins the plan-time arm and experiment
digests, and the a2→a3 model revision shows up exactly as the moved
arm digest, recorded in `docs/experiments.md` §Protocol revisions.

## Commands

```bash
npm run experiment -- --config experiments/pilot-24.config.json --preflight
npm run smoke -- --config experiments/pilot-24.config.json --arm frontier-b --case completed-run-adoption
npm run trial -- --config out/experiments/pilot-24/smoke/frontier-b.trial.config.json \
  --case completed-run-adoption --trial smoke-completed-run-adoption-frontier-b-a<N> \
  --out out/experiments/pilot-24/smoke --execute
npm run trial -- --collect out/experiments/pilot-24/smoke/smoke-completed-run-adoption-frontier-b-a<N>
npm run smoke -- --report <trial-dir> --config experiments/pilot-24.config.json
```

## Attempt ledger

The budget (one original plus at most two diagnostic retries, three
attempts total across the issue) is fully spent:

| attempt | outcome | link that failed |
| --- | --- | --- |
| `smoke-…-a1` | environment failure — no model call | `--seed-repo` resolved against the project dir because `--out` stayed relative; yuurei found no seed, cli exit 2, ~100 ms. Defect filed as #51, fixed in `638613d` (`trialDirFor` resolves `--out` to absolute) |
| `smoke-…-a2` | agent launch failure | `codex exec` exited 1 in 4.2 s: `The 'gpt-5.1-codex' model is not supported when using Codex with a ChatGPT account.` Empty patch; submission froze the unmodified seed and graded `fail` (INV-1–5). Drove the recorded revision `gpt-5.1-codex` → `gpt-6-sol` |
| `smoke-…-a3` | real agent run, blocked by sandbox | `gpt-6-sol` under ChatGPT auth: 24.6 s, exit 0, multi-turn session — read the workspace, located the missing branch in `src/workflow.ts`, proposed the correct edit, could not apply it: the codex exec default is a read-only workspace with unanswerable approval prompts. Empty patch → unchanged submission → `fail` (INV-1–5). Defect filed as #52 |

Attempt accounting behaved as specified: `a1`'s sidecar kept the id
consumed even though its record is an early environment failure, and
`a3` was correctly the last allocatable attempt.

## Step-5 inspection

- **Environment/visibility**: same-user readability of maintainer paths
  inside the cell was re-confirmed by the pre-smoke
  `spike:yuurei --only visibility-claude` probe (tripwire fired as
  expected). Yuurei `level1` isolates configuration and environment
  only — not the filesystem; no stronger claim is made anywhere.
- **Cleanup**: the per-run cell (`<tmp>/yuurei-*`) is removed;
  the trial directory retains the run's `trace.json`, stdout/stderr
  logs, `changes.json`, `patch.diff`, `baseline-manifest.json`,
  `resolved-profile.json`, the frozen `submission/` tree, and grade
  reports. No `auth.json` exists anywhere under the trial directory —
  the bridged credential copy was scrubbed as documented.
- **Runtime exit vs wrapper exit**: `cli_exit` and
  `execution.exit_code` agreed on a3 (both 0) and legitimately
  disagreed on a1 (cli exit 2 with no run dir — a launch failure, not a
  runtime outcome).
- **Requested vs resolved identities**: `model.requested` is recorded
  (`gpt-5.1-codex` on a2, `gpt-6-sol` on a3); `model.resolved` is
  `unobserved` — the trace does not carry the model the endpoint
  actually served. Recorded capture gap.
- **Token/cost/time coverage**: a3 usage is complete — input 105,112
  (cached 93,568), output 1,491, reasoning 417. Cost is `absent`:
  ChatGPT subscription auth does not expose per-run pricing, exactly
  the trade-off recorded when the arm moved to the auth-file bridge.
- **Grade-only replay**: a2 and a3 were each regraded once with
  `--collect` (no model call). Both replays are identical — same
  outcome, same per-invariant results, same submission and grader
  digests.

## Classification caveat

The report classifies a2 and a3 as `result_class: "model"` because a
grade exists — but neither grade is a meaningful model verdict: a2's
agent never started and a3's agent was forbidden from writing. An
unchanged-submission `fail` is indistinguishable from a real model
failure at grade level. Smoke notes (and the pilot journal) must read
the transcript diagnostics and `changes.json` before treating a `fail`
as model behavior. The fail-closed taxonomy still did its job on a1
(environment).

## Readiness decision for the 24-slot pilot

**Not ready.** Two blockers:

1. `frontier-b` cannot produce a non-trivial submission until #52 is
   fixed — codex exec defaults to a read-only workspace, so every slot
   would grade `fail` without measuring the model. Fix direction
   (profile `config.toml` with `sandbox_mode`/`approval_policy`, or a
   yuurei-side option) is recorded in the issue; verification requires
   one real run, which is deliberately *not* claimed from this issue's
   exhausted budget.
2. `frontier-a` is not usable on this host — `claude-code` is not
   installed (preflight reports `not ready — not installed`).

What the smoke *did* prove end to end: preparation → seed → launch →
collect → freeze → grade → replay → retain → sanitized report, with
single-use attempt ids, sidecar-pinned attribution, config-drift
detection, honest confound logging, and credential hygiene. The two
integration defects it surfaced are filed as #51 (fixed) and #52
(open). Expansion to the measured pilot waits on #52 and a `frontier-a`
runtime.
