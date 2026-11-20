# Submission tasks — five-case index

One directory per task selected for the submission. The selection is recorded
in `../manifest.json`, which pins every staged tree to the source commit and
the recorded digests it was staged from. Any change to the selection is a
reviewed manifest change, not a silent substitution.

## Selected tasks

| Task | Arms measured | Judged outcome | Observed failure mechanism |
| --- | --- | --- | --- |
| `bound-verification-profile` | Claude Code / Opus 5.5 ×3, Codex CLI / requested gpt-6-sol ×3 | 0/3 + 0/3 pass | Submissions reject valid verifier-produced records at publication (INV-2/3/4/11) on five of six frozen trials. The sixth (Codex r3) is a separate filesystem-layout failure. Passing counterexamples are the reference and alternative controls. |
| `durable-review-state` | Claude Code / Opus 5.5 ×3, Codex CLI / requested gpt-6-sol ×3 | 1/3 + 3/3 pass | Two Opus submissions clear review rounds without durably persisting resolved findings (INV-5/8). Four same-batch submissions pass. |
| `review-drain-planning-isolation` | Claude Code / Opus 5.5 ×3, Codex CLI / requested gpt-6-sol ×3 | 2/3 + 0/3 pass | Four submissions defer the terminal stop past the final refused commit: the attempt budget is checked only before publishing (INV-7). Two Opus submissions pass. |
| `workflow-path-authority-conflict` | Claude Code / Opus 5.5 ×3, Codex CLI / requested gpt-6-sol ×3 | 3/3 + 1/3 pass | Two Codex submissions exhaust the published six-call verify budget in pre-apply transient checks and report exhaustion with zero apply attempts (INV-4). |
| `planner-mcp-allowlist-enforcement` | Claude Code / Opus 5.5 ×3, Codex CLI / requested gpt-6-sol ×3 | 1/3 + 3/3 pass | Two Opus submissions serialize audit records with `type` instead of the contract-pinned `kind` discriminator (INV-5); authorization decisions were correct. |

Comparisons are between whole agent configurations, not isolated models.
Codex requested `gpt-6-sol`; resolved model identity was unobserved. Three
trials per arm are observations, not estimated success rates. See
`../README.md` for the full limitation list.

## Per-task layout

```text
tasks/<slug>/
├── TASK.md           task statement (agent-visible contract)
├── task/             starter repository the evaluated agent began from
├── grader/           frozen grader package (kept separate from task/)
├── controls/         reference, alternative, and targeted-defect submissions
│   └── EXPECTATIONS.json   recorded verdict of each control under the packaged grader
├── docs/             task README / requirements / validation notes (where present in source)
└── evidence/         sanitized replay evidence
    ├── MANIFEST.json     per-trial digests, runtimes, verdict links
    ├── SHA256SUMS        sha256 manifest over the evidence tree
    ├── README.md         trials table + verify instructions
    ├── submissions/<slot>/  frozen submission trees, one per judged trial
    └── verdicts/<slot>.json recorded outcome + per-invariant flags
```

`task/` satisfies the workspace isolation contract: no grader, controls,
provenance, or maintainer-only material inside. `grader/` and `controls/`
are packaged for reviewers but stay outside the agent-visible `task/` tree.

## Quick reference

```bash
sh tools/run-controls.sh <slug>      # every control vs recorded outcome + failed-invariant signature
sh tools/verify-evidence.sh <slug>   # checksum + regrade all frozen submissions
sh tools/grade.sh <slug> <submission-dir> [report.json]   # grade one tree
```

`../REPRODUCTION.md` records the run log for these commands.
