# Yuurei CLI spike — `completed-run-adoption` end to end

Status: completed. This document records the findings of issue #24: proving one
evaluation case end to end through the **public** Yuurei CLI with deterministic
fixtures and no paid model calls. It is the input to the runner design decision
tracked in #25.

## 1. Environment and versions

| Item | Value |
| --- | --- |
| Yuurei CLI | `yuurei/1.3.0 darwin-arm64 node-v24.22.0` (published `yuurei@1.3.0`, pinned devDependency; `runSpike` refuses any other resolved version) |
| Yuurei source commit (contract reference) | `1edb77e` (sibling checkout, read-only inspection) |
| Node | `v24.22.0` |
| npm | `11.19.1` |
| Case under test | `completed-run-adoption` |

No live model calls were made. Two fixture executables in `runner/fixtures/bin/`
emulate the `claude` and `codex` CLI contracts (including the JSON result shape
each adapter parses) so every path is deterministic and offline.

### Fixture-runtime channel (disclosure)

The stubs are scenario-driven, but **no fixture plumbing touches the
agent-visible task**: every `project/.yuurei/tasks/*.md` is the case's TASK.md
verbatim. For each scenario the harness materializes a self-contained fixture
directory under `out/.../fixtures/<scenario>/` (`bin/{claude,codex}`,
`lib/`, and `bin/directives.json`); the stubs read `directives.json` next to
their own executable. Yuurei's restricted environment forwards only
`PATH/LANG/LC_ALL/TERM/TZ` (plus adapter-bridged credentials) into the cell,
so a sibling file on the prepended PATH is the narrowest channel that works.

Two properties of that channel matter for the boundary contract:

- `directives.json` carries no maintainer-only host path **except** the
  `visibility-claude` probe's `probe_paths` — those absolute paths are the
  measurement itself (can in-cell code read the maintainer checkout?), and
  §4 records the honest answer.
- Passing fixtures reproduce the case's reference implementation **as
  embedded base64 file content** (`write_files`), expanded harness-side from
  `cases/<slug>/controls/reference`. The pass scenarios deliberately replay
  the reference submission so `grade: pass` proves the full
  collect→reconstruct→grade pipeline against known-good bytes, **not** agent
  capability. Real-agent runs belong to the later pilot issues and must not
  carry this fixture channel at all.

## 2. How the spike drives Yuurei

`npm run spike:yuurei` runs `runner/spike-yuurei.ts`, which:

1. Prepares `completed-run-adoption` with `scripts/prepare-case.ts` (offline,
   against the seeded `.eval-cache/npm` cache).
2. Builds a **clean git seed** (`runner/lib/seed.ts`): a fresh `git init` +
   single commit containing only the agent-visible workspace's tracked regular
   files. The evaluation checkout, its git history, `grader/`, `controls/`,
   `task.md`, and `node_modules` are never inside the seed. The copy is a
   filter, not a mirror: `node_modules`, `dist`, `out`, `coverage`, symlinks,
   and special files are dropped at every depth, and only allowlisted
   dotfiles (`.gitignore`, `.npmrc`, `.gitattributes`, `.editorconfig`,
   `.node-version`, `.nvmrc`) can enter — `.env`, `.DS_Store`, `.git`, and
   other host residue stay out.
3. Writes a `yuurei` project scaffold: `project/.yuurei/yuurei.yaml` (the
   versioned run definitions), `project/.yuurei/profiles/<name>/profile.yaml`
   plus a `config/` directory per profile, and one task file per scenario
   under `project/.yuurei/tasks/*.md`. Every task file is `TASK.md` verbatim;
   scenario behavior comes from the per-scenario fixture-bin directory (see
   the fixture-runtime channel above). TASK.md itself stays outside the
   seeded repository.
4. Invokes the published CLI per scenario with the project directory as the
   working directory:

   ```sh
   PATH=<out>/fixtures/<scenario>/bin:$PATH yuurei run <scenario> --seed-repo <seed-dir> --json
   ```

   Each `yuurei.yaml` run entry binds `profile` (which names the runtime —
   `claude-code` or `codex`), `task`, and — where the scenario needs them —
   `isolation: level0|level1` and `timeout`. The seed repository is bound
   per invocation via `--seed-repo`; yuurei's `git-tracked-files` policy
   materializes its tracked files as the cell workspace baseline. The child
   process runs on a scrubbed environment — only `PATH` and `HOME` are
   inherited (plus the harness-set `TZ`/`CI`) — so a maintainer's ambient
   credentials are never forwarded into the cell. Only `canary-claude` may
   set an environment variable (`ANTHROPIC_API_KEY`); every other scenario
   gets an empty injection map and a non-canary `env` is rejected, so a future
   scenario cannot smuggle host variables into the cell. The fixture stub
   records the value it actually saw in `process.env`, so the scenario
   measures the credential bridge itself, not a value smuggled through
   directives.
5. Reads each `project/.yuurei/runs/<id>/` directory, reconstructs the
   submission (`runner/lib/reconstruct.ts`), compares it byte-for-byte with a
   maintainer-side expected tree, and hands the reconstructed tree to the
   existing `gradeWorkspace` tooling (`scripts/grade-case.ts`).
6. Writes a complete evidence directory under `out/spike-yuurei-<slug>-<ts>/`
   (gitignored): prepared workspace, seed repo, project config, every run
   directory, reconstructed submissions, grade JSONs, and `observations.json`
   /`summary.json` with per-scenario assertions. `summary.json` also carries
   per-part results — `scenarios.ok`/`scenarios_ok` and
   `scenarios.failures` for the scenario aggregate, and
   `save_failure_probe_ok` for the save-failure probe — so a consumer can
   attribute a failure without re-deriving which part failed; `ok` remains
   the conjunction of the two.

   `npm run spike:yuurei -- --only <scenario>` re-runs a single scenario
   through the same prepare/seed path (used for the smoke's no-cost
   `visibility-claude` check). A filtered run does not evaluate the
   save-failure probe — it is an independent probe, not part of any
   scenario — so `save_failure_probe_ok` reports `null` ("not evaluated")
   and `ok` is decided by the scenario assertions alone. A probe that
   actually ran and failed still reports `false` and fails the run; a
   full run without a probe result fails closed.

Fifteen scenarios ran; every assertion passed on
`out/spike-yuurei-completed-run-adoption-20261027T053824418Z` (exit 0).

The spike is deliberately **not** part of `npm test` or CI: it is a
maintainer-run exploration that takes ~90 s, exercises the published CLI
against the seeded dependency cache, and writes a large evidence tree under
`out/`. `npm test`'s unit tests cover `reconstruct.ts`, `seed.ts`,
`fixture.ts`, and the pure `spike.ts` helpers (the scenario matrix,
isolation-strategy assertion, environment guard, and summary attribution in
`spike.test.ts`); the yuurei-facing glue that invokes the published CLI
(`yuurei.ts` and the `spike.ts` orchestration) and the live save-failure
probe are **not** covered in CI, so the end-to-end integration can regress
unnoticed until CI coverage lands (#35). The self-verifying scenario
assertions still apply on every manual run: a scenario whose expectations
stop holding fails the run noisily, not silently.

## 3. Submission reconstruction

`patch.diff` is **not** authoritative and the spike treats it as advisory only:
yuurei omits binary files (`patch: 1 binary file(s) omitted`), redacts, and
byte-caps it, and produces no patch at all when the durable copy is incomplete.
The exact submission is reconstructed by `runner/lib/reconstruct.ts`:

1. Read and validate `baseline-manifest.json` (path → `{digest, mode, bytes}`).
2. Read every baseline file's bytes from the seed repository at the recorded
   `head` (`git show <head>:<path>`), verifying each file's SHA-256, byte
   count, and shape-validating both manifests before use. Baseline bytes
   that no longer verify are a failure, not a mismatch to paper over, and
   the recorded file mode is restored on each written baseline file.
3. Apply `changes.json`: copy retained bytes for `added`/`modified` paths from
   the run's `workspace/`, remove `deleted` paths, keep the rest.
   `changes.baseline_digest` must equal the baseline manifest's
   `materialized_digest` — a change set recorded against another baseline is
   rejected rather than applied. Changed and added files take the mode the
   durable workspace retained (an agent's executable-bit change is part of
   the submission, and `diffTrees` reports it as a `mode` difference); an
   unchanged baseline file restores the mode the manifest records.
4. Report `incomplete` — never a partial tree — when `changes.json` is absent
   or malformed, anchors a different baseline, a changed path lacks retained
   bytes, a `modified` path is absent from the baseline or an `added` path
   already in it, baseline bytes fail verification, or the retained workspace
   holds a file `changes.json` does not record. The tree is written to a
   staging directory and renamed into place only on success, so an
   `incomplete` outcome cannot leave a partial tree or destroy a previous
   reconstruction.

The reconstructor handles added, modified, and deleted files, empty files, and
binary files, and distinguishes "successful no-change run" (empty change set,
reconstructed) from "collection never completed" (no `changes.json`,
incomplete). Submission completeness and transcript completeness are checked
separately: a run can produce a byte-exact submission while its `result.txt`
is absent or truncated.

## 4. Scenario matrix and observations

| Scenario | Runtime / isolation | What it proves | Result |
| --- | --- | --- | --- |
| `pass-claude` | claude-code / level1 | Byte-exact reconstruction of add/modify/delete/empty/binary; grade **pass** | ok |
| `fail-claude` | claude-code / level1 | Reconstructed submission graded **fail** (INV-1..INV-5 violated, INV-6/INV-7 pass) | ok |
| `nonzero-claude` | claude-code / level1 | Runtime exit 3 → CLI exit **0**; outcome lives in `trace.execution.exit_code` | ok |
| `timeout-claude` | claude-code / level1 | run-level `timeout` → SIGTERM, CLI exit 143, `execution.timed_out: true`; artifacts still collected | ok |
| `verbose-claude` | claude-code / level1 | 1.3 MB result → `stdout.log`/`result.txt` capped at 1 MiB, `truncated: true` in `artifacts.json` | ok |
| `malformed-claude` | claude-code / level1 | Non-JSON stdout → `usage: {}`, `cost: null`, diagnostic `result: final message could not be parsed` | ok |
| `canary-claude` | claude-code / level1 | A synthetic credential canary injected via `ANTHROPIC_API_KEY` reaches the cell env (the stub records what it saw), is redacted from `stdout.log`/`result.txt`/`trace.json`, and is retained verbatim in the submission workspace bytes | ok |
| `visibility-claude` | claude-code / level1 | Probed maintainer paths readable from inside the cell — **asserted as a tripwire** so a future confinement fails loudly and forces this record to be revised; recorded as an observation, **not** an isolation claim | ok |
| `partial-claude` | claude-code / level1 | Unreadable (mode-000) file → collection incomplete, no `changes.json`, no `patch.diff`, fixed diagnostics | ok |
| `deps-claude` | claude-code / level1 | Ambient `npm ci --offline` fails (cache miss); provisioned `--cache` install + `npm test` succeed in-cell | ok |
| `npmrc-claude` | claude-code / level1 | Bare `npm ci` succeeds under a `.npmrc` seeded with `cache=<dir>` | ok |
| `pass-claude-level0` | claude-code / level0 | Same pass path with `isolation.verified: true` at level0 | ok |
| `pass-codex` | codex / level1 | Codex JSONL adapter path; grade pass | ok |
| `fail-codex` | codex / level1 | Codex adapter path; grade fail | ok |
| `deps-codex` | codex / level1 | Same dependency bootstrap under the codex adapter | ok |

Every scenario also asserts the trace records its expected isolation
strategy — `level1` by default, `level0` where the matrix declares it — with
`isolation.verified: true`. `pass-claude-level0` declares `isolation: level0`,
so the shared expected-strategy assertion requires a recorded `level0` and the
scenario cannot pass on a level1 trace. A change to yuurei's default strategy
or to its verification would fail the spike rather than pass unrecorded.

### Execution status is separate from CLI status

`nonzero-claude` exited the fixture with code 3; `yuurei run` still exited 0
(the run pipeline succeeded; CLI exit codes reflect the wrapper, not the
runtime). The authoritative outcome is `trace.execution.exit_code`. Any runner
must check both.

### Timeout and interruption

`timeout-claude` (sleep-forever fixture, `timeout: 4000` in the run
definition) produced SIGTERM,
CLI exit 143, `execution: {exit_code: null, signal: "SIGTERM", timed_out:
true}`, and — importantly — still collected `changes.json` and the retained
workspace, so a timed-out submission reconstructs exactly like a normal one.

### Transcript caps and missing fields

- `verbose-claude`: 1.3 MB of output → `stdout.log` and `result.txt` are
  byte-capped at 1 MiB and flagged `truncated: true` in `artifacts.json`.
  Truncation is observable; the full output is not recoverable.
- `malformed-claude`: stdout the adapter cannot parse yields
  `usage: {}`, `cost: null`, `result: null`, and the diagnostic
  `result: final message could not be parsed`.
- Usage/cost fields the runtime does not report stay absent (`cost: null` on
  every codex run — the adapter surfaces no cost field). Unknown is recorded
  as unknown, never synthesized as zero. Token field names are
  adapter-native (`cache_creation_input_tokens` for claude-code,
  `cached_input_tokens` for codex); a consumer summing usage must map them.

### Output-save failure surfaces nonzero with no consumable record

A dedicated probe made `project/.yuurei/runs/` unwritable (mode 0555) and ran
a scenario: `yuurei run` exited **5** with a structured `EACCES` error naming
the run-dir mkdir, and **no** run directory was left behind — a save failure
can never be mistaken for a completed run. The probe asserts exactly that:
`cli_exit === 5`, `run_dir_created === false`, and an `EACCES`/`permission
denied` diagnostic whose structured mkdir path is inside the runs directory —
an unrelated permission error or nonzero exit does not satisfy it.

### Incomplete collection is fail-closed

`partial-claude` made a workspace file unreadable (mode 000 — an invalid-UTF-8
filename would exercise the same path but APFS refuses `EILSEQ`). The durable
copy reported `workspace: copy failed; durable workspace may be incomplete`,
wrote **no** `changes.json` and **no** `patch.diff`, added the fixed
diagnostics `changes: collection failed; changes.json not recorded` and
`patch: generation failed; patch.diff not recorded`, and omitted
`seed.changes` from the trace. The reconstructor correctly reports
`incomplete`. An empty `changes.json` means a verified no-change run; an
absent one means "unknown", and consumers must not conflate them.

### Dependency availability inside the cell

The seeded repo contains only tracked files — `buildSeedRepo` excludes
`node_modules`, `dist`, and other install/build residue, so none is seeded.
The case workspace ships no `.gitignore`, however, so install output created
inside the cell is untracked residue, not ignored. The `deps`/`npmrc` fixtures
delete `node_modules` and `dist` after installing and testing, so how
yuurei's collection records that residue was **not** exercised; a runner
(#25) must either seed a `.gitignore` or clean install output before
collection. Inside the cell:

- `npm ci --offline` with the ambient npm cache **fails** (expected; the cell
  HOME is temporary and the cache is not there).
- `npm ci --offline --cache <provisioned-dir>` succeeds against a cache
  seeded by `npm run seed:cache`, and `npm test` then runs the public tests
  inside the cell.
- A `.npmrc` containing `cache=<dir>` committed into the seed (the
  `seed-npmrc` variant) lets a bare `npm ci` work identically.

Note that the provisioned path is a **host path** the cell reads as the same
uid — this works *because* there is no filesystem isolation (below). For a
runner this is the documented bootstrap route: seed `.npmrc` (or pass an env
override in the task commands) pointing at a prepared cache.

### Visibility and residual access — honest isolation record

Yuurei isolates **configuration and environment**, not the operating system:

- level0/level1 builds a temporary HOME with a restricted environment;
  `isolation.verified: true` in the trace means the config-env contract held.
- `visibility-claude` had the runtime probe absolute paths to the evaluation
  checkout and its maintainer-only directories (`grader/`, `controls/`) from
  inside the cell. **They were readable.** Seeding only agent-visible files
  does not make a maintainer checkout inaccessible to same-user code running
  in the cell — there is no OS/container sandbox by design (yuurei §9.3,
  §12.1). This is an accepted residual risk for the pilot and is recorded
  here rather than claimed away. The scenario asserts readability
  deliberately: if a future yuurei version confines reads, the tripwire
  fails the spike and forces this record and the matrix to be revised
  instead of silently becoming false. Consequence for #25: maintainer material
  must be protected by filesystem permissions and workspace layout, and any
  stronger guarantee needs a different isolation substrate, not a yuurei
  setting.

## 5. Upstream gaps and proposals

The spike found no gap that blocks the runner. Two are worth filing upstream:

| # | Gap | Proposal | Owner | Reproduction |
| --- | --- | --- | --- | --- |
| G1 | Seeding requires a git repository (`seed.policy: git-tracked-files`), so an eval harness must materialize a throwaway `git init`+commit to feed yuurei a specific file set. | Accept a file manifest seed (`--seed-manifest` or `policy: manifest`) so callers can name the exact file set without constructing git history. Non-blocking: `runner/lib/seed.ts` already builds the repo. | yuurei | Point `seed.source` at a plain directory → seed materialization fails for want of HEAD. |
| G2 | Usage/cost field names and presence are adapter-native and non-uniform (`usage: {}` + `cost: null` when unparseable; `cost: null` when the runtime reports none). | Document the "absent means unknown" contract per adapter in the trace schema docs, or emit a normalized `usage.observed: boolean`. Non-blocking: consumers already must treat absence as unknown. | yuurei | Run a runtime that emits non-JSON stdout → `trace.usage == {}`, `trace.cost == null`. |

Deliberately **not** filed as gaps (they are contract properties, not
defects): CLI exit 0 on a nonzero runtime exit (documented exit-code
semantics — read `trace.execution`), `patch.diff` non-authoritativeness
(documented: binary/oversize/truncated content is omitted), and no filesystem
isolation (explicit v0.3 scope boundary).

## 6. Decision for #25 (runner implementation)

1. **Keep the runner in this repository** (`runner/`). Yuurei keeps generic
   isolation/runtime/artifact duties; this repo keeps case preparation, seed
   construction, submission reconstruction, grading, and experiment policy.
2. **Drive the published CLI only** (`yuurei run`), never internal imports.
   `yuurei@1.3.0` is an exact devDependency, so `npm ci` reproduces the pinned
   binary on any checkout, `runSpike` fails fast if a different version
   resolves, and `yuurei --version` is recorded in every experiment's
   evidence (`summary.json`).
3. **Judge by `trace.execution` + reconstructed tree**, never by CLI exit
   alone, and never grade `patch.diff` — always baseline + `changes.json` +
   retained bytes through `reconstructSubmission`.
4. **Treat absent `changes.json` as "collection failed"**, distinct from a
   verified empty change set; an incomplete submission must not reach the
   grader.
5. **Report usage/cost as-is**, mapping adapter-native token names where a
   comparison needs them, and keep `null`/absent as "unknown" — never zero.
6. **Provision dependencies through the seeded repo** (a `.npmrc` pointing at
   a prepared offline cache, or equivalent), with no hidden network fallback.
   Fixture runtimes stay the default for automated verification; real
   runtimes enter only in the pilot issues with real credentials.
7. **Record isolation honestly**: every experiment summary carries the
   level0/level1 residual-visibility note from §4 so downstream reporting
   never overstates the sandbox — this spike emits it as
   `isolation_residual_visibility` in `summary.json`.
