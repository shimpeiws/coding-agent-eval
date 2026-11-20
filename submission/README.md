# coding-agent-eval — micro1 Eval Hackathon submission

## 1. Short description

Five reproducible software-engineering tasks evaluate whether frontier coding
agents preserve explicit contracts for verification, durable state, bounded
execution, and audit outputs.

Across 30 frozen Claude Code and Codex submissions, deterministic graders
identify task-specific failures alongside successful counterexamples. The
package includes grading code, controls, and frozen outputs so reviewers can
independently verify the reported verdicts without additional model calls.
Results describe the tested agent configurations and task contracts; model
identity and evidence limitations are documented below.

## 2. Video walkthrough link

https://youtu.be/XbCJ99QlyRI

The walkthrough is 4 minutes 53 seconds long and available without login or
an access request through an unlisted YouTube link.

For readable code and diagrams, please select 1080p in Settings → Quality.

## 3. Domain and expertise

Domain: evaluation of AI coding agents on realistic software-engineering
work — specifically whether whole agent configurations preserve explicit
verification, durable-state, bounded-retry, serialization, and
budget-authority contracts inside TypeScript codebases.

The eval draws on software-engineering agent evaluation practice (task
design, deterministic grading, control submissions), TypeScript/npm build
and test tooling, reproducibility engineering (frozen tree digests,
checksum-verified evidence, byte-deterministic packaging), and the author's
own production incident record: each of the five tasks is derived from a
documented coding-agent failure, with provenance recorded as opaque
incident identifiers.

## 4. What it tests and why it matters

These TypeScript tasks examine whether coding-agent configurations preserve
explicit verification, durable-state, bounded-retry, and serialization
contracts. Each task is a small project derived from a documented agent
failure; a grader checks the externally observable invariants the original
failure violated, so a passing-looking submission that breaks the same
invariant is caught. The five cases support task-specific failure claims —
this package does not argue a general model-superiority thesis.

It is for reviewers and researchers assessing the reliability of coding
agents on contract-bound work, and for teams designing similar evals. The
gap it addresses: aggregate benchmarks report scores; this package ships
executable evidence of *how* frontier configurations fail — each frozen
submission can be regraded locally to the recorded verdict, so the failure
mechanism is inspectable rather than asserted.

## 5. Setup and run instructions

### Requirements

- Node.js >= 24 (`node --version`; recorded environment: v24.22.0, npm
  11.19.1)
- Network access for `npm ci` the first time each workspace installs
  (subsequent runs reuse the npm cache). **No API keys or credentials are
  needed for any step** — see `.env.example`, which states this explicitly.

### Reviewer quickstart

```bash
unzip submission.zip && cd submission

# 1. Replay every frozen submission of one task and compare verdicts:
sh tools/verify-evidence.sh workflow-path-authority-conflict
#    -> per-trial "-> pass/fail (reproduced)" lines, SHA256SUMS ok

# 2. Run every packaged control for that task:
sh tools/run-controls.sh workflow-path-authority-conflict
#    -> reference and alternative pass; every targeted defect fails

# 3. Grade a single tree by hand:
sh tools/grade.sh workflow-path-authority-conflict \
    tasks/workflow-path-authority-conflict/evidence/submissions/<slot>
```

Replace the slug with any of the five tasks in `tasks/`, or pass `all`.
`REPRODUCTION.md` documents every command with its recorded output.

### Runtime and cost

- `verify-evidence.sh all`: tens of minutes — each of 30 trials installs
  two small npm trees and runs a grader suite (seconds to about a minute
  each). `run-controls.sh all`: comparable, 45 control gradings.
- No model calls, no API keys, no external cost for any replay step.
- Historical trial cost (not needed for verification): the 12 Opus trials
  of the newest batch reported ≈ $3.52 total; the Codex arm reported no
  cost estimate, and the two older batches recorded no usage/cost data.

## 6. Models tested and results

Two agent configurations ("arms"), three judged trials per task per arm —
30 judged trials total. Scores are judged-trial pass counts over three
trials; they are observations, not estimated success rates.

| Arm label | Runtime | Requested model | Resolved model |
| --- | --- | --- | --- |
| `claude-opus-5-5` / `opus-5-5` | Claude Code 2.1.314 | `claude-opus-5-5` | `claude-opus-5-5` |
| `pilot-12-codex` (older batches) | Codex CLI 0.165.0 | `gpt-6-sol` | not exposed by the runtime — unobserved, not claimed |
| `frontier-b` (newer batches) | Codex CLI 0.166.0 | `gpt-6-sol` | not exposed by the runtime — unobserved, not claimed |

Run dates and settings:

- `bound-verification-profile`, `durable-review-state`: `pilot-12-codex` and
  `claude-opus-5-5` batches, late October 2026 (recorded as "2026-10";
  plans frozen 2026-10-30/31).
- `review-drain-planning-isolation`: `frontier-6-rdpi` batch, 2026-11-03.
- `workflow-path-authority-conflict`, `planner-mcp-allowlist-enforcement`:
  `frontier-24-i179` batch, 2026-11-03.
- Settings per batch: 3 repetitions per task per arm, concurrency 1,
  retries 0, 30-minute agent timeout. Temperature and reasoning effort are
  not settable through the harness run definitions — provider defaults
  applied and are recorded as such. Trials ran under yuurei 1.3.0 level-1
  isolation; packaged replay does not depend on it.

### Results

| Task | Claude Code / Opus 5.5 | Codex / requested gpt-6-sol | Observed failure mechanism |
| --- | --- | --- | --- |
| `bound-verification-profile` | 0/3 pass | 0/3 pass | Rejects valid verifier-produced records at publication (INV-2/3/4/11), five of six trials. |
| `durable-review-state` | 1/3 pass | 3/3 pass | Clears review rounds without persisting resolved findings (INV-5/8). |
| `review-drain-planning-isolation` | 2/3 pass | 0/3 pass | Defers the terminal stop past the final refused commit; attempt budget checked only before publishing (INV-7). |
| `workflow-path-authority-conflict` | 3/3 pass | 1/3 pass | Exhausts the published six-call verify budget in pre-apply transient checks; reports exhaustion with zero apply attempts (INV-4). |
| `planner-mcp-allowlist-enforcement` | 1/3 pass | 3/3 pass | Writes audit records with `type` instead of the contract-pinned `kind` (INV-5); authorization decisions correct. |

Full detail per task: `tasks/<slug>/evidence/README.md` and `MANIFEST.json`.

## 7. Failure analysis

Where and why the configurations fail is summarized in the results table
above and documented per task in `tasks/<slug>/evidence/README.md`. The
mechanisms are contract violations, not capability ceilings: each failing
arm has passing trials or passing packaged controls on the same task, and
each failing trial violates one small invariant set while satisfying the
rest.

### How the evidence holds up

- Every task's source identity is pinned: the same source commit
  (`0e851dc…`) plus SHA-256 tree digests for `task/`, `grader/`, and
  `controls/` recorded in `manifest.json` and re-verified by the packaging
  gate — a draft or silently substituted case fails the check.
- Every packaged submission is the byte-frozen tree the recorded verdict was
  judged under (submission digest verified at staging); the packaged grader
  is the same frozen grader (`grader_tree_digest` recorded per trial).
- `tools/verify-evidence.sh` regrades each frozen submission with the
  packaged grader and compares outcome + failed-invariant set against the
  recorded verdict. This is deterministic regrading of frozen agent
  outputs — the package does not, and cannot, reconstruct the original
  model sessions. Where historical execution traces are unavailable they
  are identified as such in each task's `evidence/README.md` and under
  "Limits and counterevidence" below.
- The five tasks were judged in four batches (30 packaged trials total).
  Independent agent sessions previously re-verified the two newer bundles
  end-to-end (583 and 2,350 checksums, 30/30 verdicts) before packaging.

### Limits and counterevidence

- Comparisons are whole agent configurations, not isolated models. Codex
  requested `gpt-6-sol`; resolved model identity was unobserved and is not
  claimed anywhere in this package.
- Three trials per arm are observations, not estimated success rates.
- `bound-verification-profile` has no passing *trial*: all six judged
  submissions failed (five via the shared mechanism). Its passing
  counterexamples are the reference and alternative controls, recorded in
  `controls/EXPECTATIONS.json`.
- `planner-mcp-allowlist-enforcement` demonstrates an output-serialization
  contract failure, not an allowlist bypass or wrong permission decision.
- The two older tasks (`bound-verification-profile`,
  `durable-review-state`) predate the plan-digest freeze format, so their
  `plan_digest`/`config_digest` are recorded as null; their submission and
  grader digests are still pinned. Full Claude tool histories are
  permanently unavailable for the durable-state evidence — packaged replay
  covers graded submissions only.
- Yuurei level-1 isolation used at trial time is not an OS filesystem
  boundary; packaged replay does not depend on it.
- A pass does not establish general correctness: grader coverage is bounded
  and case constraints include synthetic requirements that reviewers should
  distinguish from the original incidents.
- The maintainer-local source bundles (pre-sanitization harness records)
  are not reviewer-accessible; they are also not needed for replay because
  every frozen submission ships inside this package. Public external
  retrieval URLs are tracked separately — the source matrix still marks a
  human-retrieval gate open, and this package does not claim it closed.

## 8. Prior work and sources

- This eval builds on the coding-agent-eval case repository
  developed before the hackathon; the tasks, graders, and packaging were
  prepared for the event on top of that base, and AI coding tools were used
  in authoring. The author reviewed all AI-assisted task, reference, and
  grader work.
- No existing external benchmarks or datasets are used; all five tasks are
  original works derived from the author's own documented incidents.
- License: MIT for all package content, including tooling, task workspaces,
  graders, controls, documentation, and recorded evidence; see `LICENSE`.
  Evidence retains the historical limitations documented above. Runtime
  dependencies are installed separately under their own licenses.
- No credentials, private data, or raw execution logs are packaged.
  Host-specific artifacts (`node_modules`, `.npmrc` with local cache
  settings, `prepared/` directories, OS cruft) are stripped at staging and
  recorded as `sanitized` entries in each evidence manifest.
- Provenance is recorded as opaque incident identifiers and issue/PR
  numbers only; no private repository is referenced.

## Appendix — package contents

```text
submission/                 (ZIP root)
├── README.md               this file
├── LICENSE                 MIT license for code, documentation and evidence
├── .env.example            states that no API keys or credentials are needed
├── REPRODUCTION.md         step-by-step reproduction guide + recorded run log
├── manifest.json           versioned selection manifest: 5 tasks, source
│                           commit, pinned task/grader/controls digests, trials
├── tasks/                  one directory per task (see tasks/README.md)
│   └── <slug>/
│       ├── TASK.md         task statement
│       ├── task/           agent-visible starter repository
│       ├── grader/         frozen grader package (outside task/)
│       ├── controls/       reference / alternative / targeted-defect submissions
│       ├── docs/           task notes (requirements, validation, README)
│       └── evidence/       frozen submissions + recorded verdicts + SHA256SUMS
└── tools/
    ├── grade.sh            grade one submission tree with the packaged grader
    ├── run-controls.sh     run every packaged control vs recorded expectations
    └── verify-evidence.sh  verify checksums + replay every frozen submission
```
