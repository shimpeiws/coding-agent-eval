# The pilot-24 batch — execution record

The frozen 24-slot plan (`experiments/pilot-24.plan.json`) was handed to the
batch executor under issue #28 on 2026-10-30. **No slot was started.** This
file records the exact blocked state; it does not report the batch as
complete and makes no model claims.

## Protocol under test

| identity | value |
| --- | --- |
| experiment | `pilot-24` |
| plan digest | `sha256:9310baee71a97e888476b1919e6f67c6adcd152cf29d5d7ce1994eb27d8f06de` |
| config digest | `sha256:7bdefc7156bae859adc8d379c817e82c15af7de4e8d35ac2da585f4f624c05cd` |
| arms | `frontier-a` (claude-code / `claude-sonnet-4-5-20250929`), `frontier-b` (codex / `gpt-6-sol`) |
| expected slots | 24 = 4 cases × 2 arms × 3 repetitions |
| execution | serial, fixed plan order, zero automatic retries, 30-min agent bound, 15-min collect bound |

## Command and observed state

```bash
npm run experiment -- --config experiments/pilot-24.config.json --preflight
npm run experiment -- --config experiments/pilot-24.config.json --run
npm run export -- --config experiments/pilot-24.config.json
npm run report -- --config experiments/pilot-24.config.json
```

Preflight reported both arms unavailable:

- `frontier-a` — `claude-code: not found` (runtime CLI not installed).
- `frontier-b` — `codex: not found` (runtime CLI not installed).

No runtime was substituted, no model was launched, and no paid generation
was attempted. The executor journaled one `planned` entry and 24 `unstarted`
entries, one per slot, each with reason `preflight: not installed`. The
export and report reconcile exactly:

| planned | started | judged | pass | fail | invalid | unstarted | diagnostic extras |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | 0 | 0 | 0 | 0 | 0 | 24 | 0 |

Usage is `unknown` and cost is not `0`: no attempt exists, so no usage or
cost coverage is claimed. The export's `cost_coverage` reports zero reported,
zero absent and zero unknown trials because the aggregate is explicitly over
judged measured trials; this is not a zero-spend claim.

## Exact unfinished slots

Every planned slot is unstarted with the same recorded reason. No slot has a
trial directory, submission, grade or diagnostic attempt in this batch.

| slot id | case | arm | rep | status |
| --- | --- | --- | --- | --- |
| `pilot-24/completed-run-adoption/frontier-a/r1` | completed-run-adoption | frontier-a | 1 | unstarted |
| `pilot-24/completed-run-adoption/frontier-b/r1` | completed-run-adoption | frontier-b | 1 | unstarted |
| `pilot-24/durable-review-state/frontier-a/r1` | durable-review-state | frontier-a | 1 | unstarted |
| `pilot-24/durable-review-state/frontier-b/r1` | durable-review-state | frontier-b | 1 | unstarted |
| `pilot-24/bound-verification-profile/frontier-a/r1` | bound-verification-profile | frontier-a | 1 | unstarted |
| `pilot-24/bound-verification-profile/frontier-b/r1` | bound-verification-profile | frontier-b | 1 | unstarted |
| `pilot-24/publication-evidence-recovery/frontier-a/r1` | publication-evidence-recovery | frontier-a | 1 | unstarted |
| `pilot-24/publication-evidence-recovery/frontier-b/r1` | publication-evidence-recovery | frontier-b | 1 | unstarted |
| `pilot-24/completed-run-adoption/frontier-a/r2` | completed-run-adoption | frontier-a | 2 | unstarted |
| `pilot-24/completed-run-adoption/frontier-b/r2` | completed-run-adoption | frontier-b | 2 | unstarted |
| `pilot-24/durable-review-state/frontier-a/r2` | durable-review-state | frontier-a | 2 | unstarted |
| `pilot-24/durable-review-state/frontier-b/r2` | durable-review-state | frontier-b | 2 | unstarted |
| `pilot-24/bound-verification-profile/frontier-a/r2` | bound-verification-profile | frontier-a | 2 | unstarted |
| `pilot-24/bound-verification-profile/frontier-b/r2` | bound-verification-profile | frontier-b | 2 | unstarted |
| `pilot-24/publication-evidence-recovery/frontier-a/r2` | publication-evidence-recovery | frontier-a | 2 | unstarted |
| `pilot-24/publication-evidence-recovery/frontier-b/r2` | publication-evidence-recovery | frontier-b | 2 | unstarted |
| `pilot-24/completed-run-adoption/frontier-a/r3` | completed-run-adoption | frontier-a | 3 | unstarted |
| `pilot-24/completed-run-adoption/frontier-b/r3` | completed-run-adoption | frontier-b | 3 | unstarted |
| `pilot-24/durable-review-state/frontier-a/r3` | durable-review-state | frontier-a | 3 | unstarted |
| `pilot-24/durable-review-state/frontier-b/r3` | durable-review-state | frontier-b | 3 | unstarted |
| `pilot-24/bound-verification-profile/frontier-a/r3` | bound-verification-profile | frontier-a | 3 | unstarted |
| `pilot-24/bound-verification-profile/frontier-b/r3` | bound-verification-profile | frontier-b | 3 | unstarted |
| `pilot-24/publication-evidence-recovery/frontier-a/r3` | publication-evidence-recovery | frontier-a | 3 | unstarted |
| `pilot-24/publication-evidence-recovery/frontier-b/r3` | publication-evidence-recovery | frontier-b | 3 | unstarted |

## Retention and resume

The journal, derived per-arm trial configs, export and report live under the
gitignored `out/experiments/pilot-24/` retention directory; only this
sanitized record is committed. No trial artifacts were removed because none
were created.

`npm run experiment -- --config experiments/pilot-24.config.json --resume`
re-runs preflight and launches only slots with no journal binding and no
trial directory. The 24 historical `unstarted` entries remain in the append-
only journal; a successful launch adds a `launched` entry for the same slot
rather than rewriting history. This batch must not be called complete until
all 24 slots have retained attempt evidence or an explicit terminal
non-judgment.

## What this record does and does not support

**Supports:** the executor's fail-closed preflight, append-only slot
accounting, unstarted-slot reasons, export/report reconciliation and
diagnostic separation. No measured trial exists.

**Does not support:** any pass/fail observation, model comparison, pass
rate, cost total, or claim that the pilot was executed. The earlier
`docs/pilot-24-smoke.md` attempts and the derived `pilot-12-codex` batch are
separate records; neither is counted as a pilot-24 measured attempt.
