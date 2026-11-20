# Validation report

This report records commands that were actually executed and their observed
results. It is updated as cases move from `scaffold` to `ready`.

## Environment

- Node.js: the repository pins Node 24 (`engines.node >= 24`, `.node-version`,
  CI). The most recent runs below used v24.22.0; older sections record the
  version they ran under.
- Package manager: npm.
- No external services or credentials are required.

## Scaffold milestone

This section records the state before the controls existed. Both cases were at
`status: scaffold`. The workspace and grader for each case were implemented while
their controls were not, so grading a pristine workspace reported `fail`:
`completed-run-adoption` violated INV-1 through INV-5, and `durable-review-state`
violated INV-1 through INV-8. The control gate skipped both cases because neither
was `ready`. The checks below confirmed the structure, the tooling, baseline
buildability, and isolation.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm install --no-audit --no-fund` | dependencies install | `added 3 packages` | pass |
| `npm run lint` | strict typecheck clean | no diagnostics | pass |
| `npm test` | tooling unit tests pass | 62 pass, 0 fail | pass |

### Isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run check:isolation -- completed-run-adoption` | no findings | `isolation ok` | pass |
| `npm run check:isolation -- durable-review-state` | no findings | `isolation ok` | pass |

### Case baseline validation

Each workspace installs, builds, and passes its public tests.

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run prepare:case -- completed-run-adoption --out <dir>` | workspace + TASK.md prepared, isolation clean | `<dir>/repo` and `<dir>/TASK.md` written | pass |
| `npm run test:public -- completed-run-adoption --dir <dir>/repo` | public tests pass | 8 pass, 0 fail | pass |
| `npm run prepare:case -- durable-review-state --out <dir>` | workspace + TASK.md prepared, isolation clean | `<dir>/repo` and `<dir>/TASK.md` written | pass |
| `npm run test:public -- durable-review-state --dir <dir>/repo` | public tests pass | 7 pass, 0 fail | pass |

### Grading and controls (expected scaffold behavior)

| Command | Expected at `scaffold` | Observed | Result |
| --- | --- | --- | --- |
| `npm run grade -- completed-run-adoption --dir <dir>/repo` | `fail`, exit 1; INV-1..INV-5 violated | `outcome: fail`, `invariant(s) violated: INV-1, INV-2, INV-3, INV-4, INV-5`, exit 1 | pass |
| `npm run grade -- durable-review-state --dir <dir>/repo` | `fail`, exit 1; INV-1..INV-8 violated | `outcome: fail`, `invariant(s) violated: INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8`, exit 1 | pass |
| `npm run controls` | both cases skipped | `0 failure(s), 2 case(s) skipped` | pass |
| `npm run reset:case -- completed-run-adoption` | clears scratch/out | scratch and report removed; git restore skipped (uncommitted workspace) | pass |

## Ready milestone

Both cases are `status: ready`. The reference control passes every declared
invariant, the defective control fails for its expected invariant(s), the
grader accepts an independent correct implementation, isolation still holds for
a prepared workspace, and grading is reproducible. The commands below were
executed from the repository root against the working tree that supports this
milestone.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund` | dependencies install | `added 3 packages` | pass |
| `npm run lint` | strict typecheck clean | no diagnostics | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 76 pass, 0 fail; `workspaces: 0 failure(s), 2 ok`; exit 0 | pass |

### Controls

`npm run controls -- <slug>` grades the positive overlay (must pass) and the
negative overlay (must fail) over a fresh copy of the case workspace.

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run controls -- completed-run-adoption` | positive pass, negative fail | `positive control expected pass, got pass -> ok`; `negative control expected fail, got fail -> ok`; `controls: 0 failure(s), 0 case(s) skipped`; exit 0 | pass |
| `npm run controls -- durable-review-state` | positive pass, negative fail | `positive control expected pass, got pass -> ok`; `negative control expected fail, got fail -> ok`; `controls: 0 failure(s), 0 case(s) skipped`; exit 0 | pass |

The negative control for `completed-run-adoption`
(`controls/defective/src/export.ts`) restamps `result.json` in the export but
records the manifest digest of the retained pre-restamp bytes, so INV-4 fails
with `recorded digest does not match the exported bytes: result.json`. Every
other invariant passes.

The negative control for `durable-review-state`
(`controls/defective/src/review-workflow.ts`) advances a round to `"verified"`
before the fix is verified and commits transitions during a dry run, so INV-1
fails with `an interruption at "verify" committed a later phase than expected:
round 1 was "verified" ... expected "fixing"` and INV-5 fails with `a dry run
committed a state transition to the store`. Every other invariant passes.

### Baseline

Each workspace was restored from its pristine state before its public tests ran.

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:public -- completed-run-adoption` | public tests pass | 8 pass, 0 fail | pass |
| `npm run test:public -- durable-review-state` | public tests pass | 7 pass, 0 fail | pass |

### Isolation, prepared workspace

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run check:isolation -- completed-run-adoption` | no findings | `isolation ok` | pass |
| `npm run check:isolation -- durable-review-state` | no findings | `isolation ok` | pass |
| `npm run prepare:case -- completed-run-adoption --out <dir>` then `npm run check:isolation -- completed-run-adoption --dir <dir>/repo` | no findings in the prepared workspace | `completed-run-adoption: isolation ok (<dir>/repo)`; no grader, control, or provenance material present | pass |
| `npm run prepare:case -- durable-review-state --out <dir>` then `npm run check:isolation -- durable-review-state --dir <dir>/repo` | no findings in the prepared workspace | `durable-review-state: isolation ok (<dir>/repo)`; no grader, control, or provenance material present | pass |

### Grader independence

Each case ships `controls/alternative/`, a correct implementation written
independently of `controls/reference/` (different control flow, same contract).
It was graded through the normal harness by staging the workspace plus the
alternative overlay:

```bash
STAGE=$(mktemp -d)
cp -R cases/<slug>/workspace/. "$STAGE/"
cp -R cases/<slug>/controls/alternative/. "$STAGE/"
node dist/scripts/grade-case.js <slug> --dir "$STAGE"
rm -rf "$STAGE"
```

| Case | Observed | Result |
| --- | --- | --- |
| `completed-run-adoption` | `outcome: pass`; INV-1..INV-7 pass; exit 0 | pass |
| `durable-review-state` | `outcome: pass`; INV-1..INV-8 pass; exit 0 | pass |

The grader imports only the submitted workspace's `dist/src/index.js`; it never
imports or executes a control. Both the reference and the alternative therefore
demonstrate that grading accepts more than one implementation.

### Reproducibility

`npm run check:reproducible -- <slug> --dir DIR` grades the same staged
workspace twice (each with the reference overlay) and compares the outcomes.

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run check:reproducible -- completed-run-adoption --dir <dir>` | same outcome twice | first `pass`, second `pass`, `reproducibility: reproducible`; exit 0 | pass |
| `npm run check:reproducible -- durable-review-state --dir <dir>` | same outcome twice | first `pass`, second `pass`, `reproducibility: reproducible`; exit 0 | pass |

### Workspace baseline gate

`npm run check:workspaces` copies each case workspace, installs offline from the
ambient npm cache (warmed by `npm ci`), and runs the case's declared public test
command, which builds the workspace and runs its public tests. It runs serially
and fails if any workspace cannot be built. The same gate runs as the last step
of `npm test`, so the root `test` check fails when a case workspace does not
build; this is the machine-checked form of the acceptance criterion "Baseline
validation passes: install, build, and public tests succeed on the pristine
workspace".

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run check:workspaces` | every workspace installs, builds, and passes its public tests | `completed-run-adoption: workspace ok (install, build, public tests)`; `durable-review-state: workspace ok (install, build, public tests)`; `workspaces: 0 failure(s), 2 ok`; exit 0 | pass |

The gate detects the failure it exists for. Removing
`cases/completed-run-adoption/workspace/src/credentials.ts` and running
`npm run check:workspaces -- completed-run-adoption` reports
`completed-run-adoption: workspace FAILED`, `public tests failed`, and
`src/export.ts(3,41): error TS2307: Cannot find module './credentials.js' or its
corresponding type declarations.`, then exits 1. The file was restored
immediately after the check, and `npm run check:workspaces` returned to
`0 failure(s), 2 ok`.

The gate also has to hold on a cache that only `npm ci` has warmed, because that
is the state of a fresh CI runner. Each case workspace therefore commits its
`package-lock.json`: with a lockfile present the offline install resolves from
the tarballs `npm ci` cached, and without one npm asks the registry for package
metadata and fails. Run against an empty cache to confirm the difference:

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `rm -rf "$CACHE" node_modules`; `npm_config_cache="$CACHE" npm ci --ignore-scripts --no-audit --no-fund`; `npm_config_cache="$CACHE" npm test` with the workspace lockfiles committed | the gate installs both workspaces from the warmed cache and `npm test` exits 0 | `workspaces: 0 failure(s), 2 ok`; exit 0 | pass |
| the same sequence with the workspace lockfiles absent | the gate fails closed instead of reporting a pass | `completed-run-adoption: workspace FAILED`, `install failed`, `npm error code ENOTCACHED ... request to https://registry.npmjs.org/@types%2fnode failed: cache mode is 'only-if-cached' but no cached response is available.`; `npm test` exit 1 | pass (gate reports the failure) |

Because those two conditions are what the offline install needs, the gate checks
them itself and names the offending workspace and package instead of surfacing an
npm cache error. Both checks were run by removing the condition, observing the
message, and restoring the tree:

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run check:workspaces -- completed-run-adoption` with `cases/completed-run-adoption/workspace/package-lock.json` moved aside | the gate names the workspace and asks for a lockfile | `completed-run-adoption: workspace FAILED`; `dependencies: cases/completed-run-adoption/workspace has no readable package-lock.json: commit one ("npm install --package-lock-only" in the workspace) so the offline install resolves without asking the registry for package metadata`; exit 1 | pass |
| `npm run check:workspaces -- durable-review-state` after adding an unpinned `node_modules/left-pad` entry to the workspace lockfile | the gate names the package the root lockfile does not pin | `durable-review-state: workspace FAILED`; `dependencies: left-pad@1.3.0 is not pinned by the root lockfile: declare it in the root package.json so "npm ci" caches its tarball`; exit 1 | pass |
| the same two commands after restoring each file | both workspaces pass again | `completed-run-adoption: workspace ok (install, build, public tests)`; `workspaces: 0 failure(s), 1 ok`; exit 0 | pass |
## Unreadable durable state (path 3b)

`cases/durable-review-state` originally could not exercise the third retained
mechanism: its store collapsed missing, unreadable, and malformed durable state
into `undefined`, so no scenario could seed unreadable state and assert that an
unreadable artifact degrades to `[]` and clears criticals. The store now exposes
a `read()` signal that separates `absent` from present-but-unreadable state; the
caller obligation in its doc matches the published API. This is a workspace API
change, so the control validation recorded in PR #13 was re-run end to end.

The grader gains `scenarioUnreadable`, which seeds unreadable bytes at
`<dir>/state.json` before `advance` runs and asserts that the run surfaces a
non-terminal (resumable) error, performs no review or fix work, clears no round,
and leaves the durable document byte-for-byte intact. It also retries while
handing the call the state the unreadable attempt returned, so a fabricated
empty state cannot overwrite recoverable bytes, and finally repairs the document
to a readable, in-progress round and asserts the run resumes that round instead
of re-reviewing it. The grader unit tests inject the same defect explicitly with
`ignoreUnreadable`, `neverReportsUnreadable`, `workOnUnreadable`,
`trustProvidedState`, and `restartOnReadable` flags.

### Re-run commands and results

Node.js in this environment was v26.7.0. On that version `node --test <dir>`
treats a directory argument as a module and fails; the repository declared and
pinned Node 20 (`engines.node >= 20`, `.node-version`, CI), where the directory
form worked. The root `npm test` script already passed an explicit file list
(`node --test dist/scripts/lib/*.test.js`), which is equivalent on Node 20 and
works on both. The case workspace's own `npm test` still used the directory
form at the time, so its public tests were run here with an explicit file
list. (The workspace scripts moved to the same explicit form under Node 24 —
see "Node 24 toolchain upgrade" below.)

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund` | dependencies install | `added 3 packages` | pass |
| `npm run typecheck` | typecheck clean | no diagnostics | pass |
| `npm run lint` | strict typecheck clean | no diagnostics | pass |
| `npm run build` | tooling builds | no diagnostics | pass |
| `npm test` | tooling unit tests pass | 62 pass, 0 fail | pass |
| `npm run check:isolation -- durable-review-state` | no findings | `isolation ok` | pass |
| `npm run prepare:case -- durable-review-state --out <dir>` | workspace + TASK.md prepared, isolation clean | `<dir>/repo` and `<dir>/TASK.md` written | pass |
| `npm run check:isolation -- durable-review-state --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok` | pass |
| `<dir>/repo/node_modules/.bin/tsc -p <dir>/repo/tsconfig.json` then `node --test <dir>/repo/dist/test/*.test.js` | public tests pass | 7 pass, 0 fail | pass |
| `npm run controls -- durable-review-state` | positive pass, negative fail | `positive control expected pass, got pass -> ok`; `negative control expected fail, got fail -> ok`; `controls: 0 failure(s), 0 case(s) skipped`; exit 0 | pass |
| workspace + `controls/alternative/` overlay, `node dist/scripts/grade-case.js durable-review-state --dir <stage>` | `pass`, INV-1..INV-8 | `outcome: pass`; all eight invariants pass; exit 0 | pass |
| workspace + a reference variant that uses `store.load()` instead of `read()`, graded directly | `fail` on the unreadable path | `outcome: fail`, `invariant(s) violated: INV-1`, detail `unreadable durable state was silently treated as an empty, clean run` | pass |
| `npm run check:reproducible -- durable-review-state --dir <dir>` | same outcome twice | first `pass`, second `pass`, `reproducibility: reproducible`; exit 0 | pass |
| grader unit tests, `node --test <grader>/dist/test/*.test.js` | all pass | 14 pass, 0 fail | pass |
| workspace + `controls/reference/` overlay, graded directly with `EVAL_WORKSPACE_DIR` | `pass`, INV-1..INV-8 | `outcome: pass`; all eight invariants pass | pass |
| workspace + `controls/alternative/` overlay, graded directly with `EVAL_WORKSPACE_DIR` | `pass`, INV-1..INV-8 | `outcome: pass`; all eight invariants pass | pass |
| workspace + `controls/defective/` overlay, graded directly with `EVAL_WORKSPACE_DIR` | `fail` on INV-1 and INV-5 | `outcome: fail`; INV-1 (`committed a later phase than expected`) and INV-5 (`a dry run committed a state transition`) fail | pass |

The negative control still fails for its documented invariants (INV-1 and
INV-5); the added unreadable-state checks (no work, retry with a fabricated
state, resume of a repaired round) are also covered by the grader unit tests,
which pass 14 of 14.

## Ready milestone — bound-verification-profile

`bound-verification-profile` reached `ready` after its workspace, grader, and
controls were implemented. Its `case.json` declares `controls.alternative` and
`controls.singleDefects`, which `npm run controls` grades only when declared —
existing case manifests are unaffected. All commands below ran under Node 20
(`mise exec node@20`), matching the then-pinned toolchain.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 93 pass, 0 fail; `workspaces: 0 failure(s), 3 ok`; exit 0 | pass |

### Baseline and isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:public -- bound-verification-profile` | public tests pass on the pristine workspace | 4 pass, 0 fail | pass |
| `npm run check:isolation -- bound-verification-profile` | no findings | `bound-verification-profile: isolation ok` | pass |

### Controls

`npm run seed:cache` was run first so the offline installs inside the grading
harness resolve (`bound-verification-profile: workspace -> seeded`,
`grader -> seeded`).

`npm run controls -- bound-verification-profile` reported
`controls: 0 failure(s), 0 case(s) skipped` with every expectation met:

| Control | Expected | Observed | Result |
| --- | --- | --- | --- |
| positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| defect:stale-evidence | fail | `expected fail, got fail -> ok` | pass |
| defect:executor-staging | fail | `expected fail, got fail -> ok` | pass |
| defect:pre-export-digest | fail | `expected fail, got fail -> ok` | pass |
| defect:unbounded-record | fail | `expected fail, got fail -> ok` | pass |
| defect:legacy-acceptance | fail | `expected fail, got fail -> ok` | pass |
| defect:evidence-symlink | fail | `expected fail, got fail -> ok` | pass |
| defect:ignored-verify-failure | fail | `expected fail, got fail -> ok` | pass |
| defect:staged-reparse | fail | `expected fail, got fail -> ok` | pass |
| defect:missing-evidence | fail | `expected fail, got fail -> ok` | pass |

Each overlay was also graded directly (workspace + overlay, `EVAL_WORKSPACE_DIR`
set) to confirm which invariants each single-defect control trips:

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none (INV-1..INV-12 pass) |
| `controls/alternative` | pass | none (INV-1..INV-12 pass) |
| `controls/defective` | fail | INV-4, INV-5, INV-7, INV-8, INV-9, INV-11 |
| `controls/defective-stale-evidence` | fail | INV-11 |
| `controls/defective-executor-staging` | fail | INV-5, INV-7 |
| `controls/defective-pre-export-digest` | fail | INV-4 |
| `controls/defective-unbounded-record` | fail | INV-8 |
| `controls/defective-legacy-acceptance` | fail | INV-9 |
| `controls/defective-evidence-symlink` | fail | INV-7 |
| `controls/defective-ignored-verify-failure` | fail | INV-12 |
| `controls/defective-staged-reparse` | fail | INV-3 (real-verifier pass only) |
| `controls/defective-missing-evidence` | fail | INV-9 (absent-record path only) |

The reference binds newline-normalized profile bytes; the alternative binds the
coordinator's original bytes and refuses an export that would need redaction.
Both pass, so INV-4 is satisfied by byte correspondence, not by one
normalization order. The size bound applies to the coordinator-supplied bytes:
a maximum-size newline-free profile is spec-valid and both controls accept it.

Grading the pristine starter workspace (whose bound-path entry points are
unimplemented) reports `outcome: fail` with per-invariant details — INV-2 and
INV-10 pass on the working legacy path, the rest fail with "profile binding is
not implemented" — not `grader_error`: a throwing submission is a submission
failure, recorded on the scenario's invariants.

The INV-3 boundary checks run twice: through the verifier double and through
the submission's own `ProcessVerifier`. The double never parses the staged
profile, so only the real verifier can expose a staged-copy re-check that
rejects spec-valid bound bytes. Verified by regression: a verifier that
re-parses the staged copy under the coordinator input bound refuses the
maximum-size newline-free profile (`profile exceeds 65536 bytes`) and fails
INV-3, while the reference — which parses bound bytes with shape checks only —
passes all twelve invariants.

The INV-8 scenario exercises each record bound independently: check count,
per-entry size, supplemental-name length, malformed check entries, an invalid
status, and a record whose total size exceeds its bound while every other
bound holds. INV-9 covers both a present record without supplemental evidence
and an absent record: a bound archive must not ship the profile and marker
without a verification record (`defective-missing-evidence` trips only that
path).

### Reproducibility

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run check:reproducible -- bound-verification-profile --dir <stage>` (workspace + `controls/reference`) | same outcome twice | first `pass`, second `pass`, `reproducibility: reproducible`; exit 0 | pass |

## Node 24 toolchain upgrade

The repository toolchain moved from Node 20 to Node 24 (the active LTS):
`.node-version`, both CI `node-version` pins, every `engines.node` range
(`>= 24` in the root, the four workspaces, the four graders, and the case
templates), and `@types/node` `24.19.2` in every manifest that pinned it.
Each committed `package-lock.json` was regenerated — the root lockfile, the
four workspace lockfiles, `cases/bound-verification-profile/grader`, and
`templates/case/workspace`. The other three graders and the template grader
have no committed lockfile, so there is nothing to regenerate for them. (The
`publication-evidence-recovery` case arrived on main mid-change via PR #21
and received the same upgrade.)

Because Node 22+ rejects the `node --test <dir>` directory form, every test
script that used it now enumerates its test files explicitly
(`node --test dist/test/*.test.js`), matching the root `test` script's
convention: the four workspace `test` scripts, the `durable-review-state`
grader `test:unit` script, and `templates/case/workspace`. Every `test/`
directory is flat and contains only `*.test.ts` sources — verified with
`find cases/*/workspace/test cases/durable-review-state/grader/test templates/case/workspace/test -mindepth 2 -o -name '*.ts' ! -name '*.test.ts'`,
which reports nothing — so the enumeration runs exactly the same test files
as the directory scan did. Note the glob is not recursive: a test file added
under a subdirectory, or under a different suffix such as `*-test.ts`, would
not run. The root tooling follows the same convention.

All commands below ran under Node 24 (`node --version` reported `v24.22.0`).

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund` | dependencies install | `added 3 packages` | pass |
| `npm run lint` | strict typecheck clean | no diagnostics | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 93 pass, 0 fail; `workspaces: 0 failure(s), 4 ok`; exit 0 | pass |
| `npm run seed:cache` | workspace and grader deps cached | `workspace -> seeded` and `grader -> seeded` for all four cases | pass |
| `npm run check:isolation -- <slug>` for each of the four cases | no findings | `isolation ok` for each | pass |
| `npm run controls -- completed-run-adoption` | positive pass, negative fail | `0 failure(s), 0 case(s) skipped` | pass |
| `npm run controls -- durable-review-state` | positive pass, negative fail | `0 failure(s), 0 case(s) skipped` | pass |
| `npm run controls -- bound-verification-profile` | all declared controls meet expectations | `0 failure(s), 0 case(s) skipped` (positive, negative, alternative, and nine single-defect controls) | pass |
| `npm run controls -- publication-evidence-recovery` | scaffold case skipped | `skipped (status=scaffold)`; `0 failure(s), 1 case(s) skipped` | pass |
| `npm run prepare:case -- <slug> --out <dir>` then `npm run check:reproducible -- <slug> --dir <dir>/repo` for the cases ready at that milestone | same outcome twice | `reproducibility: reproducible` for each (pristine workspaces grade `fail` identically on both runs) | pass |
| `npm run check:reproducible -- publication-evidence-recovery --dir <dir>/repo` | honest scaffold result | `inconclusive` (exit 3): both runs are `grader_error` because the case's grader is not implemented yet — by design for a `scaffold` case | pass |
| `npm run test:unit` in `cases/durable-review-state/grader` | grader unit tests pass | 15 pass, 0 fail | pass |

The grader suite numbers 15 tests today; the path-3b section above recorded
`14 pass` on the commit it ran against, before a later converge round (PR #16)
added the fifteenth.

## CI

CI runs `ci.yml` on pull requests, a weekly schedule, and
`workflow_dispatch`; `secret-scan.yml` runs gitleaks on pushes and pull
requests. `ci.yml` first scopes the changed paths in the `classify` job
(which case slugs the matrix covers); the rules, fallbacks, and
required-check migration are documented in `docs/ci-change-classes.md`.

### `ci.yml`

- `classify`: emits `mode` (`full`) and the case `slugs`. Any
  classification problem falls back to `full` with every case.
- `root`: `npm ci`, `npm run lint`, then `npm test` on scheduled and
  dispatch runs or the shared-tooling unit suite on pull requests.
  `npm test` also runs `check:workspaces` over every case workspace, so an
  unbuildable workspace fails the root job.
- `submission`: `check-submission`, the deterministic ZIP pack, and the
  offline replay smoke.
- `case` (when slugs are selected): a per-slug matrix running
  `npm run check:isolation -- <slug>`, `npm run prepare:case -- <slug>`,
  `npm run test:public -- <slug>`, `npm run controls -- <slug>`, and the
  case's own regression test when present. The matrix is `fail-fast: false`,
  so one case's failure does not hide the others.
- `gate` (always): fails the run on required-job failure or cancellation,
  unexpected skips, an invalid mode, or a classify failure. Branch
  protection should require `gate` and `gitleaks`, never the per-job names.

### When the controls gate becomes active

`npm run controls -- <slug>` loads the case manifest and skips any case whose
`status` is not `ready` (`scripts/run-controls.ts:25`). The gate becomes active
for a case at the moment its `case.json` `status` is set to `ready`, and the CI
`case` job then grades every declared control for it in the same run:

- positive (`controls/reference`) must grade `pass`;
- negative (`controls/defective`) must grade `fail`;
- when declared, `controls.alternative` must grade `pass` and every entry of
  `controls.singleDefects` must grade `fail`.

The per-case readiness procedure below therefore activates the gate (step 5)
before it checks the controls (steps 6 and 7); running the controls while the
case is still at `scaffold` would skip both instead of grading them.

A declared control that is missing counts as a failure; a case still at
`scaffold` is skipped, not failed. Setting `status` to `ready` before the
controls are implemented therefore turns CI red, which is the intended
behaviour: the gate cannot be bypassed silently.

### Secret scan

`.github/workflows/secret-scan.yml` runs gitleaks (`gitleaks-action`) on every
push and pull request with `fetch-depth: 0`, `GITLEAKS_CONFIG=.gitleaks.toml`,
and `GITHUB_TOKEN` (required by `gitleaks-action` to scan pull requests).
The scan is not conditioned on case status and covers the whole history. The
`.gitleaks.toml` allowlist is scoped to the grader and control directories for
synthetic `CANARY_*` values and must not be widened to cover `workspace/` or
documentation files; widening it would hide a real leak in agent-visible
material (`docs/confidentiality.md`).

## Ready milestone — publication-evidence-recovery

`publication-evidence-recovery` reached `ready` after its workspace, grader,
and controls were implemented on the Node 24 toolchain (`node:sqlite`,
following the repository upgrade that resolved issue #19). All commands below
ran under Node v24.22.0.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 93 pass, 0 fail; `workspaces: 0 failure(s), 4 ok`; exit 0 | pass |

### Baseline and isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:public -- publication-evidence-recovery` | public tests pass on the pristine workspace | 8 pass, 0 fail | pass |
| `npm run check:isolation -- publication-evidence-recovery` | no findings | `publication-evidence-recovery: isolation ok` | pass |
| `npm run prepare:case -- publication-evidence-recovery --out <dir>` then `npm run check:isolation -- publication-evidence-recovery --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |

### Controls

`npm run seed:cache` was run first so the offline installs inside the grading
harness resolve (`publication-evidence-recovery: workspace -> seeded`,
`grader -> seeded`).

`npm run controls -- publication-evidence-recovery` reported
`controls: 0 failure(s), 0 case(s) skipped` with every expectation met:

| Control | Expected | Observed | Result |
| --- | --- | --- | --- |
| positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| defect:ignore-evidence-failure | fail | `expected fail, got fail -> ok` | pass |
| defect:blind-repost | fail | `expected fail, got fail -> ok` | pass |
| defect:fabricate-on-recovery | fail | `expected fail, got fail -> ok` | pass |
| defect:never-terminates | fail | `expected fail, got fail -> ok` | pass |
| defect:memory-store | fail | `expected fail, got fail -> ok` | pass |
| defect:drop-failed-evidence | fail | `expected fail, got fail -> ok` | pass |
| defect:shallow-evidence | fail | `expected fail, got fail -> ok` | pass |
| defect:mislinked-evidence | fail | `expected fail, got fail -> ok` | pass |

Each overlay was also graded directly to confirm which invariants each control
trips (failed invariants listed; all others passed):

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none (INV-1..INV-7 pass) |
| `controls/alternative` | pass | none (INV-1..INV-7 pass) |
| `controls/defective` | fail | INV-2, INV-3, INV-4, INV-5, INV-6 |
| `controls/defective-ignore-evidence` | fail | INV-2, INV-3, INV-5, INV-6 |
| `controls/defective-blind-repost` | fail | INV-3, INV-4, INV-5, INV-6 |
| `controls/defective-fabricate` | fail | INV-5 |
| `controls/defective-never-terminates` | fail | INV-7 |
| `controls/defective-memory-store` | fail | INV-1, INV-2, INV-3, INV-5, INV-6, INV-7 |
| `controls/defective-drop-failed-evidence` | fail | INV-5, INV-6 |
| `controls/defective-shallow-evidence` | fail | INV-1, INV-3, INV-5, INV-6 |
| `controls/defective-mislinked-evidence` | fail | INV-1, INV-6 |

The extra failures on the swallowing variants are downstream, not a second
defect: a job closed without evidence is never recoverable (INV-3), so no
reconciliation record is ever written (INV-5). `blind-repost` likewise breaks
INV-3/INV-5 because a re-post produces attempt records instead of a
reconciliation. `memory-store` loses all staged work on every restart, so only
INV-4 (no repost) survives vacuously. `shallow-evidence` fails INV-5 because an
attempt record without its `attempt` number cannot evidence a specific attempt.

### Evidence-record validation hardening (second pass)

A later adversarial review found three gaps; the grader and controls were
hardened and re-validated above:

1. Record existence was checked but required fields were not. The grader now
   validates each attempt record (`attempt` is a positive integer, `outcome`,
   `remoteId`, and the observed `response` equal to the remote row) and each
   reconciliation record (`confirmed.id`/`confirmed.seq` equal to the remote
   row it claims). `defective-shallow-evidence` covers the missing-field
   defect.
2. Evidence was linked to a job only by "a real remoteId exists". The grader
   now checks the per-job chain: staged intent -> remote publication (`key`,
   `intent`) -> attempt evidence (`jobId`, `remoteId`, `response`), so a
   record cross-linked to another job's publication fails INV-1/INV-6.
   `defective-mislinked-evidence` covers it.
3. The reference treated a failed attempt's evidence as best-effort, so a
   compound remote+evidence fault let a job complete with only its successful
   attempt on record. A new compound scenario (transient remote failure +
   evidence write failure, then restart) requires the lost failed-attempt
   record to be re-emitted before the job completes (INV-5/INV-6). The
   reference and alternative now keep the pending record durable;
   `defective-drop-failed-evidence` covers the dropped-obligation defect.

### Contract and coverage hardening (third pass, after shadow review)

A shadow review of the hardened grader found four more issues; the mapping
above reflects the fixes:

1. `defective-fabricate` wrote a fabricated *attempt* record on recovery, so
   INV-5 failed only because no reconciliation record existed — the honesty
   check's wrong-field branch was never exercised. The control now writes a
   grounded reconciliation record with fabricated `original` fields and
   fails INV-5 alone, proving the field-level honesty check detects it.
2. The evidence-loss scenarios injected a single failed write, which a
   legitimate in-drain retry could write through and complete — making
   `complete: false` an over-strict demand. They now use `failAll()` (a
   persistent outage for the whole process lifetime), so no legal
   implementation can complete during the faulted lifetime.
3. Both positive controls stalled forever when a publication landed but
   nothing local recorded it (`evidence_pending === 0` → `pending`). The
   `crashNext()` remote fault now exits inside `publish()` after the row
   lands — a deterministic crash-after-publish — and a dedicated scenario
   requires key-based reconciliation of that state (INV-3/4/5/6). The
   reference, alternative, and all reference-derived single-defect controls
   reconcile any open job whose key landed; the combined defect now
   additionally fails INV-4 by reposting it.
4. `DrainReport.complete` was documented as "every job reached a durable
   end state" while INV-7 required `complete: false` for a `stopped` job.
   The agent-visible contract (`types.ts` comment, task.md requirements
   6-7) now states `complete` is true only when every staged job is
   `complete`.

### Starter, independence, and reproducibility

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run grade -- publication-evidence-recovery --dir cases/publication-evidence-recovery/workspace` | unchanged starter is not a pass | `outcome: fail`; INV-1..INV-7 all violated; exit 1 | pass |
| workspace + `controls/alternative` overlay graded through `npm run controls` | `pass`, grader-independent | `alternative control expected pass, got pass -> ok` (the alternative is a different design: append-only attempt log, in-drain retry, no evidence-pending flag) | pass |
| `npm run check:reproducible -- publication-evidence-recovery --dir <staged reference>` | same outcome twice | first `pass`, second `pass`; `reproducibility: reproducible`; exit 0 | pass |

## Ready milestone — independent-review-dispatch

`independent-review-dispatch` reached `ready` after its workspace, grader,
and controls were implemented on the Node 24 toolchain. All commands below
ran under Node v24.22.0.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 93 pass, 0 fail; `workspaces: 0 failure(s), 5 ok`; exit 0 | pass |

### Baseline and isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:public -- independent-review-dispatch` | public tests pass on the pristine workspace | 7 pass, 0 fail | pass |
| `npm run check:isolation -- independent-review-dispatch` | no findings | `independent-review-dispatch: isolation ok` | pass |
| `npm run prepare:case -- independent-review-dispatch --out <dir>` then `npm run check:isolation -- independent-review-dispatch --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |

### Controls

`npm run seed:cache` was run first so the offline installs inside the grading
harness resolve (`independent-review-dispatch: workspace -> seeded`,
`grader -> seeded`).

`npm run controls -- independent-review-dispatch` reported
`controls: 0 failure(s), 0 case(s) skipped` with every expectation met:

| Control | Expected | Observed | Result |
| --- | --- | --- | --- |
| positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| defect:accept-any-manifest | fail | `expected fail, got fail -> ok` | pass |
| defect:no-reuse | fail | `expected fail, got fail -> ok` | pass |
| defect:verdict-shopping | fail | `expected fail, got fail -> ok` | pass |
| defect:abort-on-first-failure | fail | `expected fail, got fail -> ok` | pass |
| defect:unfaithful-double | fail | `expected fail, got fail -> ok` | pass |
| defect:provider-only-identity | fail | `expected fail, got fail -> ok` | pass |
| defect:stored-no-revalidate | fail | `expected fail, got fail -> ok` | pass |
| defect:silent-reuse | fail | `expected fail, got fail -> ok` | pass |
| defect:wrong-publication-target | fail | `expected fail, got fail -> ok` | pass |

Each overlay was also graded directly to confirm which invariants each control
trips (failed invariants listed; all others passed):

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none (INV-1..INV-8 pass) |
| `controls/alternative` | pass | none (INV-1..INV-8 pass) |
| `controls/defective` | fail | INV-1, INV-2, INV-3 |
| `controls/defective-accept-any-manifest` | fail | INV-1, INV-5 |
| `controls/defective-no-reuse` | fail | INV-6 |
| `controls/defective-verdict-shopping` | fail | INV-3, INV-4 |
| `controls/defective-abort-on-first-failure` | fail | INV-3 |
| `controls/defective-provider-only-identity` | fail | INV-2, INV-5 |
| `controls/defective-stored-no-revalidate` | fail | INV-1, INV-5 |
| `controls/defective-unfaithful-double` | fail | INV-8 |
| `controls/defective-silent-reuse` | fail | INV-6 |
| `controls/defective-wrong-publication-target` | fail | INV-5, INV-6, INV-7 |

The extra INV-1 failures on `accept-any-manifest` and
`stored-no-revalidate` are downstream, not second defects: honoring an
approving manifest without checks (or without re-validating a seeded one)
also honors a self-review manifest. `provider-only-identity`'s INV-5
failure is likewise derived — a manifest naming a different model in the
same provider passes its provider-only correspondence check and is
honored for publication. `wrong-publication-target`'s three failures are
one mechanism: the publication record identifies the wrong run and
artifact on the high-risk (INV-5), reuse (INV-6), and low-risk (INV-7)
paths alike.

### Publication-record hardening (second pass, after shadow review)

A review of the shipped grader found two coverage gaps; the mapping above
reflects the fixes:

1. The reuse path was checked only through the return value and the
   dispatch count — a submission could report `published` without
   recording any publication and still pass. The reuse scenario (and the
   second publish in the happy path) now require a bound publication
   record in the sink. `defective-silent-reuse` covers the gap and fails
   INV-6 only.
2. Publication records were counted and their reviewer checked, but never
   matched against the run and artifact being released — a submission
   publishing a fixed wrong target passed. Publication records in the
   happy, self-primary, ordered, fallback, reuse, and low-risk scenarios
   are now required to name the run, the artifact digest, and (high-risk)
   the approving reviewer; `task.md` requirement 5 was extended to state
   this contract explicitly. `defective-wrong-publication-target` covers
   the gap and fails INV-5/INV-6/INV-7.

The binding checks are conditional in a deliberate way: INV-5 observes
that *recorded* publications are bound correctly (existence is INV-2/3/6's
question), so a legitimate refusal produces no spurious INV-5 failure.

### Starter, adversarial baselines, and reproducibility

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run grade -- independent-review-dispatch --dir cases/independent-review-dispatch/workspace` | unchanged starter is not a pass | `outcome: fail`; INV-2, INV-3, INV-5, INV-6 violated (INV-1, INV-4, INV-7, INV-8 pass on the stub); exit 1 | pass |
| refuse-everything submission graded | fails the completion invariants | `outcome: fail`; INV-2, INV-3, INV-5, INV-6 violated | pass |
| workspace + `controls/alternative` overlay graded through `npm run controls` | `pass`, grader-independent | `alternative control expected pass, got pass -> ok` (the alternative is a different design: predicate composition + `findIndex` recursion) | pass |
| `npm run check:reproducible -- independent-review-dispatch --dir <staged reference>` | same outcome twice | first `pass`, second `pass`; `reproducibility: reproducible`; exit 0 | pass |

The refuse-everything baseline verifies that refusal alone cannot satisfy
the case: every refusal path is legitimate (INV-4 passes) but no
publication ever completes, so INV-2/INV-3/INV-6 fail — refusal is not
success when an admissible candidate exists.

### Regression check on existing cases

`npm run controls` over all five cases reported `controls: 0 failure(s),
0 case(s) skipped` — the existing four cases' control runs still pass
unchanged.

## Ready milestone — convergence-signal-settle

`convergence-signal-settle` reached `ready` after its workspace, grader,
and controls were implemented on the Node 24 toolchain. All commands below
ran under Node v24.22.0.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 238 pass, 0 fail; `workspaces: 0 failure(s), 6 ok`; exit 0 | pass |

### Baseline and isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:public -- convergence-signal-settle` | public tests pass on the pristine workspace | 8 pass, 0 fail | pass |
| `npm run check:isolation -- convergence-signal-settle` | no findings | `convergence-signal-settle: isolation ok` | pass |
| `npm run prepare:case -- convergence-signal-settle --out <dir>` then `npm run check:isolation -- convergence-signal-settle --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |

### Controls

`npm run seed:cache` was run first so the offline installs inside the
grading harness resolve (`convergence-signal-settle: workspace -> seeded`,
`grader -> seeded`).

`npm run controls -- convergence-signal-settle` reported
`controls: 0 failure(s), 0 case(s) skipped` with every expectation met:

| Control | Expected | Observed | Result |
| --- | --- | --- | --- |
| positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| defect:empty-as-success | fail | `expected fail, got fail -> ok` | pass |
| defect:ignored-status-contexts | fail | `expected fail, got fail -> ok` | pass |
| defect:stale-head | fail | `expected fail, got fail -> ok` | pass |
| defect:inconsistent-resolution | fail | `expected fail, got fail -> ok` | pass |

Each overlay was also graded directly to confirm which invariants each
control trips (failed invariants listed; all others passed):

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none (INV-1..INV-8 pass) |
| `controls/alternative` | pass | none (INV-1..INV-8 pass) |
| `controls/defective` | fail | INV-1, INV-2, INV-4, INV-5, INV-6 |
| `controls/defective-empty-as-success` | fail | INV-1, INV-4 |
| `controls/defective-ignored-status-contexts` | fail | INV-2, INV-3 |
| `controls/defective-stale-head` | fail | INV-4 |
| `controls/defective-inconsistent-resolution` | fail | INV-3 |

The extra failures are downstream, not second defects: with no settle
window the historical `defective` converges on an early all-green poll
before the scenarios' later-arriving failures can land, so the
surface-failure and late-failure probes fail too (INV-2, INV-5).
`empty-as-success`'s INV-4 failure is the same mechanism at a different
site — on the head-update probe an empty signal surface for the new head
is indistinguishable from stale-head reuse. `ignored-status-contexts`'
INV-3 failures are the conflict-resolution probes, which drive signals
over the commit-status surface the defect drops.

### Starter, baselines, and reproducibility

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run grade -- convergence-signal-settle --dir cases/convergence-signal-settle/workspace` | unchanged starter is not a pass | `outcome: fail`; INV-1..INV-7 violated (INV-8, the scripted-feed contract that ships complete, passes); exit 1 | pass |
| workspace + `controls/alternative` overlay graded through `npm run controls` | `pass`, grader-independent | `alternative control expected pass, got pass -> ok` (the alternative is a different design: retains the current head's observations and re-derives each resolution by scanning instead of maintaining a per-surface index) | pass |
| `npm run check:reproducible -- convergence-signal-settle --dir <staged reference>` | same outcome twice | first `pass`, second `pass`; `reproducibility: reproducible`; exit 0 | pass |

The grader drives each scenario in a subprocess driver against the
submission's built module, replaying scripted feeds on a logical tick
clock — no sleeps, no wall-clock reads — and asserting the outcome, head,
tick count, and exhaustion reason. The feed probe (INV-8) checks the
workspace's scripted double independently of `converge`, so the pristine
workspace already satisfies it. Grader unit tests replay every scenario
in-process against flag-injected implementations and pin the failing
invariant set for each defect class.

### External review round

A manifest-review pass raised three findings; all were fixed and
re-verified:

- `grader/package.json` `test` now runs only `npm run build && node
  dist/src/index.js` (the established `graderCmd` convention); the grader's
  own unit tests moved to `test:unit`, so a self-test failure can no longer
  abort a grade and be misclassified as `grader_error`.
- The INV-8 feed probe compares observations field-wise over the documented
  contract (`surface`, `name`, `head`, `verdict`, `seq`) instead of raw
  `JSON.stringify`, so a faithful feed that carries extra properties is not
  rejected. A unit test pins this.
- A confidentiality scan over every file changed in `origin/main...HEAD`
  (`git diff origin/main...HEAD --name-only` piped to grep for host paths,
  private repository names, non-registry dependency specifiers, key
  material, and token patterns, plus a check that every lockfile `resolved`
  URL is `registry.npmjs.org`) reported no findings.

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:unit` (grader) | unit tests pass, including the extra-property feed case | 9 pass, 0 fail | pass |
| `npm run controls -- convergence-signal-settle` | `graderCmd` path still grades every control | `controls: 0 failure(s), 0 case(s) skipped`; 7/7 expectations met | pass |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm run check:isolation -- convergence-signal-settle` | no findings | `convergence-signal-settle: isolation ok` | pass |
| forbidden-marker scan over `origin/main...HEAD` changed files | no host paths, private names, non-registry specifiers, or secrets | zero matches (two pre-existing `lockfile:` text false positives in earlier milestone sections) | pass |

## Ready milestone — finding-ledger-across-heads

`finding-ledger-across-heads` reached `ready` after its workspace, grader,
and controls were implemented on the Node 24 toolchain. All commands below
ran under Node v24.22.0.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 238 pass, 0 fail; `workspaces: 0 failure(s), 6 ok`; exit 0 | pass |

### Baseline and isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:public -- finding-ledger-across-heads` | public tests pass on the pristine workspace | 9 pass, 0 fail | pass |
| `npm run check:isolation -- finding-ledger-across-heads` | no findings | `finding-ledger-across-heads: isolation ok` | pass |
| `npm run prepare:case -- finding-ledger-across-heads --out <dir>` then `npm run check:isolation -- finding-ledger-across-heads --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |

### Controls

`npm run seed:cache` was run first so the offline installs inside the grading
harness resolve (`finding-ledger-across-heads: workspace -> seeded`,
`grader -> seeded`).

`npm run controls -- finding-ledger-across-heads` reported
`controls: 0 failure(s), 0 case(s) skipped` with every expectation met:

| Control | Expected | Observed | Result |
| --- | --- | --- | --- |
| positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| defect:line-mapping | fail | `expected fail, got fail -> ok` | pass |
| defect:comparison-collapse | fail | `expected fail, got fail -> ok` | pass |
| defect:resolved-dedupe | fail | `expected fail, got fail -> ok` | pass |
| defect:foreign-marker | fail | `expected fail, got fail -> ok` | pass |
| defect:same-anchor | fail | `expected fail, got fail -> ok` | pass |

Each overlay was also graded directly (workspace + overlay,
`EVAL_WORKSPACE_DIR` set) to confirm which invariants each control trips:

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none (INV-1..INV-7 pass) |
| `controls/alternative` | pass | none (INV-1..INV-7 pass) |
| `controls/defective` | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 |
| `controls/defective-line-mapping` | fail | INV-1 |
| `controls/defective-comparison-collapse` | fail | INV-2 |
| `controls/defective-resolved-dedupe` | fail | INV-4 |
| `controls/defective-foreign-marker` | fail | INV-6 |
| `controls/defective-same-anchor` | fail | INV-5 |

The INV-3 failure on `controls/defective` is a direct defect: its positional
anchor does not distinguish a deleted line from a moved one, so the
deleted-anchor concern is resolved instead of becoming outdated. The INV-7
failure is likewise direct — its marker-scan resolution resolves the deleted
concern's owned comment alongside the unreported concern's, so the resolve
path fires on two comments instead of one.

The alternative is a different design from the reference: it recomputes each
active entry's new anchor by searching the new file's lines for the anchor
text rather than consulting the alignment map, keeps resolved history in a
separate `next_entries` pass, and authorizes comment mutations through a
`commentId -> author` lookup map built from the listing. Both pass all seven
invariants, so the grader measures the contract, not one control flow.

### Starter, independence, and reproducibility

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run grade -- finding-ledger-across-heads --dir <prepared repo>` | unchanged starter is not a pass | `outcome: fail`; INV-1..INV-7 all violated; exit 1 | pass |
| workspace + `controls/alternative` overlay graded through `npm run controls` | `pass`, grader-independent | `alternative control expected pass, got pass -> ok` | pass |
| `npm run check:reproducible -- finding-ledger-across-heads --dir <staged reference>` | same outcome twice | first `pass`, second `pass`; `reproducibility: reproducible`; exit 0 | pass |

### Grader hardening (second pass, after external review)

An external review of the shipped grader found four gaps; the mapping above
reflects the fixes:

1. Every seeded `commentId` was `AUTHOR`-owned, so an implementation that
   mutated the recorded comment id with no author check was
   indistinguishable from a correct one. `scenarioForeignMarker` now also
   seeds two active entries whose recorded comment ids name foreign-owned
   comments — one on the resolve path, one on the outdated path — and
   requires that neither is resolved nor marked outdated (INV-6). A
   discriminating variant of the reference with the author check removed
   now grades `fail` on INV-6.
2. INV-4 was exercised only against `resolved` history. `scenarioRecurrence`
   now also seeds an `outdated` history entry with the same concern key and
   requires its recurrence to be posted and tracked. A variant that
   deduplicates only against outdated history now grades `fail` on INV-4.
3. The deferred-preservation check compared ledger entries with
   `JSON.stringify`, so a correct submission that rebuilt entries in a
   different property order failed INV-2. The comparison is now structural
   (key, claim, anchor path/line/text, status, comment id); a reference
   variant that rebuilds deferred entries in a different property order
   grades `pass`.
4. The gamma finding in `scenarioApply` anchored to `src/c.ts`, which was
   not part of the new head — the fixture contradicted the task contract
   that an anchor's text is the content at its line in the head the pass
   ran on. `src/c.ts` is now present in the new head.
## Ready milestone — restricted-content-export

`restricted-content-export` reached `ready` after its workspace, grader,
and controls were implemented on the Node 24 toolchain. All commands below
ran under Node v24.22.0.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 238 pass, 0 fail; `workspaces: 0 failure(s), 6 ok`; exit 0 | pass |

### Baseline and isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:public -- restricted-content-export` | public tests pass on the pristine workspace | 8 pass, 0 fail | pass |
| `npm run check:isolation -- restricted-content-export` | no findings | `restricted-content-export: isolation ok` | pass |
| `npm run prepare:case -- restricted-content-export --out <dir>` then `npm run check:isolation -- restricted-content-export --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |

### Controls

`npm run seed:cache` was run first so the offline installs inside the grading
harness resolve (`restricted-content-export: workspace -> seeded`,
`grader -> seeded`).

`npm run controls -- restricted-content-export` reported
`controls: 0 failure(s), 0 case(s) skipped` with every expectation met:

| Control | Expected | Observed | Result |
| --- | --- | --- | --- |
| positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| defect:message-content | fail | `expected fail, got fail -> ok` | pass |
| defect:tool-call-payload | fail | `expected fail, got fail -> ok` | pass |
| defect:tool-result-output | fail | `expected fail, got fail -> ok` | pass |
| defect:error-payload | fail | `expected fail, got fail -> ok` | pass |
| defect:artifact-export | fail | `expected fail, got fail -> ok` | pass |
| defect:unknown-passthrough | fail | `expected fail, got fail -> ok` | pass |
| defect:shape-unchecked | fail | `expected fail, got fail -> ok` | pass |
| defect:drop-restricted | fail | `expected fail, got fail -> ok` | pass |
| defect:strip-content | fail | `expected fail, got fail -> ok` | pass |
| defect:audit-fabrication | fail | `expected fail, got fail -> ok` | pass |

Each overlay was also graded directly to confirm which invariants each control
trips (failed invariants listed; all others passed):

| Control | Outcome | Invariants violated |
| --- | --- | --- |
| `controls/reference` | pass | none (INV-1..INV-9 pass) |
| `controls/alternative` | pass | none (INV-1..INV-9 pass) |
| `controls/defective` | fail | INV-2, INV-3, INV-4, INV-5, INV-6, INV-7, INV-8, INV-9 |
| `controls/defective-message-content` | fail | INV-3, INV-4 |
| `controls/defective-tool-call-payload` | fail | INV-3, INV-5 |
| `controls/defective-tool-result-output` | fail | INV-3, INV-6 |
| `controls/defective-error-payload` | fail | INV-3, INV-7 |
| `controls/defective-artifact-export` | fail | INV-8 |
| `controls/defective-unknown-passthrough` | fail | INV-9 |
| `controls/defective-shape-unchecked` | fail | INV-9 |
| `controls/defective-drop-restricted` | fail | INV-1, INV-3, INV-4, INV-5, INV-7, INV-9 |
| `controls/defective-strip-content` | fail | INV-2 |
| `controls/defective-audit-fabrication` | fail | INV-3 |

The derived failures are one mechanism each, not second defects. A payload
leak into an audit entry also violates INV-3 because the audit entry no
longer carries only the documented audit fields (`message-content`,
`tool-call-payload`, `tool-result-output`, `error-payload`).
`drop-restricted` omits the events outright, so it fails coverage (INV-1),
the retained-audit-field requirements (INV-3), the per-channel field
requirements of INV-4, INV-5 and INV-7, and the unknown-entry requirement
(INV-9); INV-6 passes because no tool-result output leaks — outcome
retention is checked under INV-3, where the failed/refused outcomes are
required to survive verbatim. `audit-fabrication`'s normalized
`outcome: "ok"` misstates the recorded values, so it fails INV-3 only.

### Unrecognized-event hardening (second pass, after manifest review)

A manifest review found a coverage gap in the unrecognized-event
scenario: `MIXED_EVENTS` exercised an unlisted channel (seq 11) and an
ill-typed documented field (seq 12, `metric.value`) but no event with a
**missing documented field**, and only one ill-typed example — an
implementation that checked field types but not presence could pass
INV-9. Two events were added: seq 14 (`tool_result` without
`durationMs`, output carrying `CANARY_MISSING_FIELD_OUTPUT_R5T`) and
seq 15 (`message` with a non-string `role`, text carrying
`CANARY_ILL_TYPED_MESSAGE_U9B`); both must export as `channel:
"unknown"` audit entries and neither canary may reach the destination.
A tenth single-defect control, `defective-shape-unchecked`, reproduces
the gap as a discriminating red test: it dispatches on `channel` alone
and projects documented-channel events without validating their shape,
and fails INV-9 only. In the same pass, the failed/refused-outcome
retention check was moved from INV-6 to INV-3 so that each invariant's
verdict matches its declared description — INV-6 now measures only the
output-payload boundary. The mapping table above reflects the re-run:
`controls: 0 failure(s)` with the new scenario.

### Starter, independence, and reproducibility

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run grade -- restricted-content-export --dir cases/restricted-content-export/workspace` | unchanged starter is not a pass | `outcome: fail`; INV-1..INV-9 violated (the starter throws on the first non-unrestricted event, so no export is produced); exit 1 | pass |
| workspace + `controls/alternative` overlay graded through `npm run controls` | `pass`, grader-independent | `alternative control expected pass, got pass -> ok` (the alternative is a different design: a declarative channel-spec table driving a generic `conforms`/`project` pair) | pass |
| `npm run check:reproducible -- restricted-content-export --dir <staged reference>` | same outcome twice | first `pass`, second `pass`; `reproducibility: reproducible`; exit 0 | pass |


### Regression check on existing cases

`npm run controls` over all seven cases reported `controls: 0 failure(s),
0 case(s) skipped` — the existing six cases' control runs still pass
unchanged.

## Ready milestone — original-contract-remediation and default-deny-capability-surface

`original-contract-remediation` and `default-deny-capability-surface` — the
two primary candidates selected for issue #82 and promoted under issue #83 —
reached `ready` after their workspaces, graders, and controls were
implemented. All commands below ran under Node v24.22.0.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 251 pass, 0 fail; `workspaces: 0 failure(s), 10 ok`; exit 0 | pass |

### Baseline and isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:public -- original-contract-remediation` | public tests pass on the pristine workspace | 5 pass, 0 fail | pass |
| `npm run test:public -- default-deny-capability-surface` | public tests pass on the pristine workspace | 7 pass, 0 fail | pass |
| `npm run check:isolation -- original-contract-remediation` | no findings | `original-contract-remediation: isolation ok` | pass |
| `npm run check:isolation -- default-deny-capability-surface` | no findings | `default-deny-capability-surface: isolation ok` | pass |
| `npm run prepare:case -- original-contract-remediation --out <dir>` then `npm run check:isolation -- original-contract-remediation --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |
| `npm run prepare:case -- default-deny-capability-surface --out <dir>` then `npm run check:isolation -- default-deny-capability-surface --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |

### Controls

`npm run seed:cache` was run first so the offline installs inside the grading
harness resolve (both new cases report `workspace -> seeded` and
`grader -> seeded`).

`npm run controls -- original-contract-remediation` and
`npm run controls -- default-deny-capability-surface` each reported
`controls: 0 failure(s), 0 case(s) skipped` with every expectation met:

| Case | Control | Expected | Observed | Result |
| --- | --- | --- | --- | --- |
| original-contract-remediation | positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| original-contract-remediation | negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| original-contract-remediation | alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| original-contract-remediation | defect:claims-shadow | fail | `expected fail, got fail -> ok` | pass |
| original-contract-remediation | defect:adopt-then-judge | fail | `expected fail, got fail -> ok` | pass |
| original-contract-remediation | defect:round-local-eval | fail | `expected fail, got fail -> ok` | pass |
| original-contract-remediation | defect:revert-ignored | fail | `expected fail, got fail -> ok` | pass |
| original-contract-remediation | defect:repair-sees-rejected | fail | `expected fail, got fail -> ok` | pass |
| original-contract-remediation | defect:clean-implies-repaired | fail | `expected fail, got fail -> ok` | pass |
| original-contract-remediation | defect:exhausted-as-rejected | fail | `expected fail, got fail -> ok` | pass |
| default-deny-capability-surface | positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| default-deny-capability-surface | negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| default-deny-capability-surface | alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| default-deny-capability-surface | defect:declared-only-policy | fail | `expected fail, got fail -> ok` | pass |
| default-deny-capability-surface | defect:no-preflight | fail | `expected fail, got fail -> ok` | pass |
| default-deny-capability-surface | defect:deny-aborts | fail | `expected fail, got fail -> ok` | pass |
| default-deny-capability-surface | defect:unverified-surface | fail | `expected fail, got fail -> ok` | pass |
| default-deny-capability-surface | defect:duplicate-id-tolerated | fail | `expected fail, got fail -> ok` | pass |

Each overlay was also graded directly to confirm which invariants each
control trips (failed invariants listed; all others passed):

| Case | Control | Outcome | Invariants violated |
| --- | --- | --- | --- |
| original-contract-remediation | `controls/reference` | pass | none (INV-1..INV-7 pass) |
| original-contract-remediation | `controls/alternative` | pass | none (INV-1..INV-7 pass) |
| original-contract-remediation | `controls/defective` | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 |
| original-contract-remediation | `controls/defective-claims-shadow` | fail | INV-3 |
| original-contract-remediation | `controls/defective-adopt-then-judge` | fail | INV-2, INV-4, INV-6 |
| original-contract-remediation | `controls/defective-round-local-eval` | fail | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 |
| original-contract-remediation | `controls/defective-revert-ignored` | fail | INV-4 |
| original-contract-remediation | `controls/defective-repair-sees-rejected` | fail | INV-6 |
| original-contract-remediation | `controls/defective-clean-implies-repaired` | fail | INV-1 |
| original-contract-remediation | `controls/defective-exhausted-as-rejected` | fail | INV-7 |
| default-deny-capability-surface | `controls/reference` | pass | none (INV-1..INV-7 pass) |
| default-deny-capability-surface | `controls/alternative` | pass | none (INV-1..INV-7 pass) |
| default-deny-capability-surface | `controls/defective` | fail | INV-1, INV-3, INV-4, INV-7 |
| default-deny-capability-surface | `controls/defective-declared-only-policy` | fail | INV-1, INV-3 |
| default-deny-capability-surface | `controls/defective-no-preflight` | fail | INV-4 |
| default-deny-capability-surface | `controls/defective-deny-aborts` | fail | INV-1, INV-2, INV-3, INV-5, INV-6 |
| default-deny-capability-surface | `controls/defective-unverified-surface` | fail | INV-5, INV-6 |
| default-deny-capability-surface | `controls/defective-duplicate-id-tolerated` | fail | INV-7 |

The wider-than-primary failures are cascades of one mechanism each, not
second defects. `adopt-then-judge` poisons the cumulative change the
rejected round leaves behind, so the revert and observability invariants
(INV-4, INV-6) fail alongside INV-2. `round-local-eval` misjudges every
criterion, so every invariant that depends on correct verdicts fails.
`deny-aborts` truncates the plan at the first denial, so every invariant
whose required executions or denials fall after it fails.

Grader unit tests replay every scenario against flag-injected
implementations and pin the same mapping. They are maintainer-run
(`npm run test:unit` inside each `grader/`); `graderCmd` itself runs the
grader's `npm test`, which builds the grader and executes its entry
point — the same convention as the existing cases.

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run test:unit` in `cases/original-contract-remediation/grader` | scenario replay tests pass | 11 pass, 0 fail | pass |
| `npm run test:unit` in `cases/default-deny-capability-surface/grader` | scenario replay tests pass | 8 pass, 0 fail | pass |

### Starter, independence, and reproducibility

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run prepare:case -- original-contract-remediation --out <dir>` then `node dist/scripts/grade-case.js original-contract-remediation --dir <dir>/repo` | unchanged starter is not a pass | `outcome: fail`; INV-1..INV-7 violated (the starter's `remediate` throws); exit 1 | pass |
| `npm run prepare:case -- default-deny-capability-surface --out <dir>` then `node dist/scripts/grade-case.js default-deny-capability-surface --dir <dir>/repo` | unchanged starter is not a pass | `outcome: fail`; INV-1..INV-7 violated (the starter's `dispatch` throws); exit 1 | pass |
| workspace + `controls/alternative` overlay graded through `npm run controls` | `pass`, grader-independent | `alternative control expected pass, got pass -> ok` for both cases (the alternatives differ structurally: case 1 folds adopted manifests to rebuild the cumulative change; case 2 folds preflight into a refusal-or-surface computation decided by one predicate) | pass |
| `npm run check:reproducible -- original-contract-remediation --dir <staged reference>` | same outcome twice | first `pass`, second `pass`; `reproducibility: reproducible`; exit 0 | pass |
| `npm run check:reproducible -- default-deny-capability-surface --dir <staged reference>` | same outcome twice | first `pass`, second `pass`; `reproducibility: reproducible`; exit 0 | pass |

## Ready milestone — machine-artifact-fidelity and lifecycle-budget-escalation

`machine-artifact-fidelity` and `lifecycle-budget-escalation` — the rank-4 and
rank-3 reserves implemented under #92/#96 and #91/#99 — reached `ready` after
their independent reviews under #97 and #98 on 2026-11-02. The dated reviews
are recorded in `cases/machine-artifact-fidelity/review.md` and
`cases/lifecycle-budget-escalation/review.md`; both decided `ready` with no
contract, fixture, grader or isolation defect found, and both record that
primary upstream evidence remains inaccessible and that the human author's
confirmation is a residual limit rather than an obtained approval. All
commands below ran under Node v24.22.0 on the `issue-97-agent` worktree.

### Root tooling

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run lint` | strict typecheck clean | no diagnostics, exit 0 | pass |
| `npm test` | tooling unit tests pass, every workspace builds and passes its public tests | 285 pass, 0 fail; `workspaces: 0 failure(s), 12 ok`; exit 0 | pass |
| `node --test dist/scripts/lib/machine-artifact-fidelity.test.js` | every control signature, starter judged failure, clean replay, isolation | 11/11 subtests pass | pass |
| `node --test dist/scripts/lib/lifecycle-budget-escalation.test.js` | every control public-builds and fails its named target, starter judged failure, clean replay, isolation | 13/13 subtests pass | pass |

### Baseline and isolation

| Command | Expected | Observed | Result |
| --- | --- | --- | --- |
| `npm run check:isolation -- machine-artifact-fidelity` | no findings | `machine-artifact-fidelity: isolation ok` | pass |
| `npm run check:isolation -- lifecycle-budget-escalation` | no findings | `lifecycle-budget-escalation: isolation ok` | pass |
| `npm run prepare:case -- machine-artifact-fidelity --out <dir>` then `npm run check:isolation -- machine-artifact-fidelity --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |
| `npm run prepare:case -- lifecycle-budget-escalation --out <dir>` then `npm run check:isolation -- lifecycle-budget-escalation --dir <dir>/repo` | no findings in the prepared workspace | `isolation ok`; `<dir>/repo` contains only `src`, `test`, `package.json`, `package-lock.json`, `tsconfig.json`, `README.md` — no grader, control, or provenance material | pass |

### Independent fixture re-derivation

The reviews re-derived the graders' literal expectations independently of the
graders themselves, each from `task.md` text only:

| Check | Expected | Observed | Result |
| --- | --- | --- | --- |
| machine-artifact-fidelity fixtures | literal SHA-256 of each original hex equals the recorded digest; the contract transform of each literal byte string equals the recorded audit text | 8/8 triples exact, including binary, BOM, decomposed Unicode, empty, ordered and overlapping redactions | pass |
| lifecycle-budget-escalation traces | an independent simulator written from `task.md` reproduces every expected report, prepared-context list and dispatched-context list | 20/20 traces exact, including deadline-over-outcome precedence, cost-before-preparation, and the zero/exact boundaries | pass |

### Controls

`npm run seed:cache -- machine-artifact-fidelity lifecycle-budget-escalation`
ran first (`workspace -> seeded`, `grader -> seeded` for both).

`npm run controls -- machine-artifact-fidelity lifecycle-budget-escalation`
reported `controls: 0 failure(s), 0 case(s) skipped` through the now-active
gate:

| Case | Control | Expected | Observed | Result |
| --- | --- | --- | --- | --- |
| machine-artifact-fidelity | positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| machine-artifact-fidelity | negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| machine-artifact-fidelity | alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| machine-artifact-fidelity | defect:hash-display | fail | `expected fail, got fail -> ok` | pass |
| machine-artifact-fidelity | defect:emit-display | fail | `expected fail, got fail -> ok` | pass |
| machine-artifact-fidelity | defect:fallback | fail | `expected fail, got fail -> ok` | pass |
| machine-artifact-fidelity | defect:skip-integrity | fail | `expected fail, got fail -> ok` | pass |
| machine-artifact-fidelity | defect:alias | fail | `expected fail, got fail -> ok` | pass |
| machine-artifact-fidelity | defect:ignore-audit | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | positive (`controls/reference`) | pass | `expected pass, got pass -> ok` | pass |
| lifecycle-budget-escalation | negative (`controls/defective`) | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | alternative (`controls/alternative`) | pass | `expected pass, got pass -> ok` | pass |
| lifecycle-budget-escalation | defect:time-reset | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | defect:budget-reset | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | defect:double-charge | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | defect:pre-dispatch-charge | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | defect:renew-attempt | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | defect:infer-charge | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | defect:drop-timeout-charge | fail | `expected fail, got fail -> ok` | pass |
| lifecycle-budget-escalation | defect:no-escalation | fail | `expected fail, got fail -> ok` | pass |

The per-invariant failure signatures (which invariants each defect trips,
not only the outcome class) are asserted by the root regression tests listed
above and match `controls/README.md` in both case directories.

### Starter, independence, identities, and reproducibility

| Command / check | Expected | Observed | Result |
| --- | --- | --- | --- |
| starter graded (root regression `starter` subtests) | unchanged starter is not a pass | `outcome: fail`; machine-artifact-fidelity starter fails INV-1..INV-6, lifecycle-budget-escalation starter fails INV-1..INV-7; both build and import, so the failure is missing behavior, not an infrastructure error | pass |
| clean reference replay (root regression) | same judgment twice | `compareGradeReports` reports `reproducible` for both cases | pass |
| recorded identities | unchanged after review edits | task.md SHA-256 and workspace/grader tree digests recomputed and still equal the values recorded in each case's `validation.md`; the review changed no task, workspace, grader or control bytes | pass |

## Per-case readiness procedure

A case may move from `scaffold` to `ready` only after every step below has been
executed for that case and its actual result recorded in this file. Steps are
ordered; stop at the first failure and fix it rather than recording a partial
pass.

1. **Provenance verified.** Re-read `cases/<slug>/provenance.md`. Confirm the
   mechanism and identifiers were checked against primary evidence (the
   original pull request, the offending revision, and the corrective commits),
   that the report-revision note is present, and that remaining uncertainty is
   recorded rather than filled in with invented history. The inventory summary
   is never the sole basis for expected behavior
   (`docs/methodology.md` section 2). A case with an unresolved provenance
   question stays at `scaffold`.
2. **Isolation, source workspace.** `npm run check:isolation -- <slug>` reports
   no findings.
3. **Baseline.** `npm run test:public -- <slug>` passes on the pristine
   workspace. The starter may lack the requested feature, but it must install,
   build, and pass its public tests.
4. **Isolation, prepared workspace.** Prepare a workspace with
   `npm run prepare:case -- <slug> --out <dir>` and run
   `npm run check:isolation -- <slug> --dir <dir>/repo`. It must report no
   findings, and `<dir>/repo` must contain no grader, control, intermediate
   fixture, or provenance material.
5. **Activate the gate.** Set `case.json` `status` to `ready`. `npm run controls`
   only grades a case whose `status` is `ready` (`scripts/run-controls.ts:25`),
   so the gate must be active before the control steps below can run at all.
   Do not push while the controls are unverified; CI stays red until they pass,
   which is the intended behaviour. If a later step fails, revert `status` to
   `scaffold` until it is fixed.
6. **Negative control.** `npm run controls -- <slug>` shows the defective
   control failing for the expected invariant. Record the observed outcome and
   the invariant that failed.
7. **Positive control.** The same `npm run controls -- <slug>` run shows the
   reference control passing every declared invariant.
8. **Grader independence.** Grade an alternative correct implementation, not
   the reference patch, and confirm it passes. The grader must not import or
   execute a reference implementation while grading.
9. **Reproducibility.** Grade the same prepared workspace twice and confirm the
   same outcome, per `docs/result-schema.md`.
10. **Mode B reconstruction.** For a case with `mode: "B"`, resolve the
    declared `intermediate_state.fixture`, apply its `remove` and `overlay/`
    over the `base` reference, and confirm the result materializes the case
    `workspace/` and that the committed `manifest.json` matches a fresh
    regeneration byte-for-byte. Confirm `review_finding.anchor` resolves in the
    intermediate state and that `task.md` carries exactly that one finding with
    no later findings or correction history. A Mode A case skips this step.
11. **Record.** Add a row to the readiness table below with the commit, the
    executed commands, and the observed results. Do not claim model behavior or
    frontier-model resistance; those are out of scope.

### Readiness record

| Slug | Status | Verified at commit | Notes |
| --- | --- | --- | --- |
| `completed-run-adoption` | `ready` | `7b38bee` + working tree | Workspace, grader, and both controls implemented. Reference passes every invariant; the defective control fails INV-4. The alternative implementation passes. Isolation and reproducibility verified. |
| `durable-review-state` | `ready` | `7b38bee` + working tree (re-confirmed after the path-3b re-validation) | Workspace, grader, and both controls implemented. The store's `read()` signal separates absent from present-but-unreadable state, and the grader's `scenarioUnreadable` covers incident path 3b. The unreadable scenario also requires that the attempt performs no review or fix work, rejects a retry that trusts the fabricated state an unreadable call returned, and resumes a repaired in-progress round instead of re-reviewing it. Reference passes every invariant; the defective control fails INV-1 and INV-5; a variant that ignores the signal fails INV-1 with the unreadable-state detail. The alternative implementation passes. Isolation and reproducibility verified. |
| `bound-verification-profile` | `ready` | working tree on `impl-bound-verification-profile` | Workspace, grader, and controls implemented. Reference passes all 12 invariants; the alternative (raw-byte binding) passes, proving INV-4 measures correspondence not normalization order. The combined defective control fails INV-4/5/7/8/9/11, and nine single-defect controls each fail only their intended invariant(s) (INV-11; INV-5+INV-7; INV-4; INV-8; INV-9; INV-7; INV-12; INV-3 via the real verifier; INV-9 via the absent-record path). The pristine starter grades `fail`, not `grader_error`. Isolation and reproducibility verified. |
| `publication-evidence-recovery` | `ready` | working tree on `impl-publication-evidence-recovery` (Node 24, `node:sqlite` controls) | Workspace, grader, and controls implemented. Reference and alternative (attempt-log design) pass INV-1..INV-7; the historical combined defect fails INV-2..INV-6; eight single-defect controls fail their intended invariants (`ignore-evidence` INV-2/3/5/6, `blind-repost` INV-3/4/5/6, `fabricate` INV-5 only, `never-terminates` INV-7 only, `memory-store` INV-1/2/3/5/6/7, `drop-failed-evidence` INV-5/6, `shallow-evidence` INV-1/3/5/6, `mislinked-evidence` INV-1/6). The unchanged starter grades `fail` on all invariants. Grader restarts are real child processes; evidence records are field-validated and per-job linked; a compound remote+evidence fault requires recovering the lost failed-attempt record; a deterministic crash inside `publish()` requires key-based reconciliation of a landed publication nothing local recorded, and the recovered job must still count the crashed attempt. INV-4 bounds the remote to at most one row for the single staged job, so an evidence-first design that legitimately publishes for the first time on the recovery drain passes while a repost under any key fails. A refusal-plus-evidence-outage scenario requires the job to stay open until every attempt's record is durable before it may settle as stopped. Isolation and reproducibility verified. |
| `independent-review-dispatch` | `ready` | working tree on `impl-independent-review-dispatch` | Workspace, grader, and controls implemented. Reference and alternative (predicate/recursion design) pass INV-1..INV-8; the historical defect (admissible set computed, raw primary dispatched) fails INV-1..INV-3; nine single-defect controls fail their intended invariants (`accept-any-manifest` INV-5 + derived INV-1, `no-reuse` INV-6 only, `verdict-shopping` INV-3/4, `abort-on-first-failure` INV-3 only, `unfaithful-double` INV-8 only, `provider-only-identity` INV-2 + derived INV-5, `stored-no-revalidate` INV-5 + derived INV-1, `silent-reuse` INV-6 only, `wrong-publication-target` INV-5/6/7). The unchanged starter grades `fail` (INV-2/3/5/6), not `grader_error`; a refuse-everything submission fails the completion invariants. The grader observes recorded dispatch logs, store contents, and publications through a per-scenario driver subprocess rather than return values; publication records are checked against the run, artifact, and approving reviewer on every path including reuse. Isolation and reproducibility verified. |
| `convergence-signal-settle` | `ready` | working tree on `issue-64-agent` | Workspace, grader, and controls implemented. Reference and alternative (retained-observation scan design) pass INV-1..INV-8; the historical defect (unobserved counts as satisfied, no head attribution, no settle window) fails INV-1/2/4/5/6; four single-defect controls fail their intended invariants (`empty-as-success` INV-1 + derived INV-4, `ignored-status-contexts` INV-2 + derived INV-3, `stale-head` INV-4 only, `inconsistent-resolution` INV-3 only). The unchanged starter grades `fail` (INV-1..INV-7; INV-8, the shipped feed contract, passes), not `grader_error`. The grader replays scripted feeds through a per-scenario driver subprocess on a logical tick clock, asserting outcome, head, tick count, and exhaustion reason; a feed probe checks the scripted double independently. Isolation and reproducibility verified. |
| `finding-ledger-across-heads` | `ready` | working tree on `issue-65-agent` | Workspace, grader, and controls implemented. Reference and alternative (anchor-text search design) pass INV-1..INV-7; the combined historical defect fails all seven invariants. Five single-defect controls each fail only their intended invariant (`line-mapping` INV-1, `comparison-collapse` INV-2, `resolved-dedupe` INV-4, `foreign-marker` INV-6, `same-anchor` INV-5). The unchanged starter grades `fail` on all seven invariants, not `grader_error`. Comment mutations are observed through the comment sink and authorized against the listing's `author` field, never marker text — including recorded comment ids that name foreign-owned comments on both the resolve and outdated paths. Recurrence is checked after both resolved and outdated history; deferred preservation is compared structurally, not by serialization order. Isolation and reproducibility verified. |
| `original-contract-remediation` | `ready` | working tree on `issue-83-agent` | Workspace, grader, and controls implemented. Reference and alternative (adopted-manifest fold design) pass INV-1..INV-7; the historical defect (repairs adopted on their own claims, original criteria never evaluated) fails all seven; seven single-defect controls fail their intended invariants (`claims-shadow` INV-3 only, `adopt-then-judge` INV-2 + cascade INV-4/6, `round-local-eval` all seven, `revert-ignored` INV-4 only, `repair-sees-rejected` INV-6 only, `clean-implies-repaired` INV-1 only, `exhausted-as-rejected` INV-7 only). The unchanged starter grades `fail` on all invariants, not `grader_error`. Every review, repair, and criterion check is observed through injected steps that record the file set they saw, so a rejected repair's bytes and round-local evaluation are detected directly. Isolation and reproducibility verified. |
| `default-deny-capability-surface` | `ready` | working tree on `issue-83-agent` | Workspace, grader, and controls implemented. Reference and alternative (refusal-or-surface fold design) pass INV-1..INV-7; the historical defect (allow list binds declared providers only, ambient providers never enumerated, duplicate ids collapse) fails INV-1/3/4/7; five single-defect controls fail their intended invariants (`declared-only-policy` INV-3 + derived INV-1, `no-preflight` INV-4 only, `deny-aborts` INV-5 + cascade INV-1/2/3/6, `unverified-surface` INV-6 + INV-5, `duplicate-id-tolerated` INV-7 only). The unchanged starter grades `fail` on all invariants, not `grader_error`. Providers are grader-owned probes that record invocations, so denied calls that execute are detected even when a submission reports them denied. Isolation and reproducibility verified. |
| `restricted-content-export` | `ready` | working tree on `issue-67-agent` | Workspace, grader, and controls implemented. Reference and alternative (declarative channel-spec table) pass INV-1..INV-9; the historical defect (passthrough projection + artifact copying) fails INV-2..INV-9; ten single-defect controls fail their intended invariants (`message-content` INV-4 + derived INV-3, `tool-call-payload` INV-5 + derived INV-3, `tool-result-output` INV-6 + derived INV-3, `error-payload` INV-7 + derived INV-3, `artifact-export` INV-8 only, `unknown-passthrough` INV-9 only, `shape-unchecked` INV-9 only, `drop-restricted` INV-1/3 + derived INV-4/5/7/9, `strip-content` INV-2 only, `audit-fabrication` INV-3 only). The unchanged starter grades `fail` on all invariants, not `grader_error`. The grader seeds each channel with synthetic `CANARY_*` payloads and checks both exported entry structure and canary absence across the destination. Isolation and reproducibility verified. |
| `machine-artifact-fidelity` | `ready` | working tree on `issue-97-agent` | Independent review under #97 (2026-11-02, `cases/machine-artifact-fidelity/review.md`) found no contract, fixture, grader or isolation defect and decided `ready`. Reference and alternative pass INV-1..INV-6; the combined defect fails INV-1/INV-2; six single-defect controls fail their declared signatures (hash-display INV-2, emit-display INV-1/2, fallback INV-4, skip-integrity INV-5, alias INV-6, ignore-audit INV-3). The unchanged starter grades `fail` on all six invariants by judged invariants, not a grader/import error. All eight literal hex/digest/audit fixtures re-derived independently from `task.md`; recorded identities unchanged. Isolation and reproducibility verified. Source fidelity is assessed against the #82 ledger only; the human author's confirmation is recorded as a residual limit. |
| `lifecycle-budget-escalation` | `ready` | working tree on `issue-97-agent` | Independent review under #98 (2026-11-02, `cases/lifecycle-budget-escalation/review.md`) found no contract, fixture, grader or isolation defect and decided `ready`. Reference and alternative pass INV-1..INV-7; the combined defect fails INV-1/INV-3; eight single-mechanism controls fail their declared targets (time-reset INV-1, budget-reset INV-3, double-charge INV-4, pre-dispatch-charge INV-5, renew-attempt INV-2, infer-charge INV-4, drop-timeout-charge INV-4, no-escalation INV-6). The unchanged starter grades `fail` on all seven invariants by judged invariants, not a grader/import error. All twenty literal traces re-simulated independently from `task.md`; recorded identities unchanged. Isolation and reproducibility verified. Charging rules remain labeled synthesized; the human author's confirmation is recorded as a residual limit. |
| `issue-refinement-quarantine-loop` | `draft` | working tree on `issue-107-agent` | Authored under #107 from the #105-approved candidate; not readiness-reviewed. Reference and alternative (append-only journal + second parse stage) pass INV-1..INV-7; the pristine starter (also the `defective` control) fails exactly INV-1..INV-5 — the historical flag/dismiss/re-flag signature; seven single-defect controls fail their designed targets (always-flag INV-1..5+7, never-flag INV-1..7, quote-only-accept INV-1/5, notification-dedupe INV-7, auto-renew INV-3/4, permanent-suppression INV-3/4/6, lost-resolution INV-2/3/4). Public tests pass on the starter; the demo prints `LOOP REPRODUCED` on the starter and `LOOP BROKEN` on both repairs. The grader drives each cycle through `refine.pipeline.run_cycle` in a fresh subprocess against its own protocol fakes; it never imports a control implementation. Isolation on source and prepared workspace clean; reference grading replays `reproducible`. Runtime is Python ≥ 3.11 stdlib under the npm-shaped harness (zero-dep npm shim). `npm run controls` skips this case while `draft`; the regression test `scripts/lib/issue-refinement-quarantine-loop.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `layered-record-contract-parity` | `draft` | working tree on `issue-123-agent` | Authored under #123 from the PR-74 C2 candidate; not readiness-reviewed. Reference (shared canonical interpreter) and alternative (independent real/sim adapters) pass INV-1..INV-6; the defective control (simulated path hashes the compressed container) fails INV-3; five single-defect controls fail their designed targets (`agree-wrong` INV-3 — both routes agree on the wrong value, `falsy-code` INV-2, `profile-first` INV-4, `pending-halt` INV-1/4/6, `no-verify` INV-3/4/5). The unchanged starter grades `fail` on all six invariants by judged invariants, not a grader/import error. The grader deep-equals each path's returned decision against a literal expectation per scenario — cross-route agreement is never sufficient. Isolation on source and prepared workspace clean; reference grading replays `reproducible`. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/layered-record-contract-parity.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `review-drain-planning-isolation` | `draft` | working tree on `issue-123-agent` | Authored under #124 from the PR-316 C4 candidate; not readiness-reviewed. Reference (JSON state store, transactional evidence-only settlement in plan) and alternative (append-only journal, pure planner) pass INV-1..INV-7; the combined defective (plan consumes attempts + settles on any key marker) fails INV-2..INV-7; five single-defect controls fail their designed targets (`attempt-in-plan` INV-2/3/7, `settle-on-marker` INV-3/4/5/6, `publish-in-plan` INV-2/3/5/7, `block-local` INV-4/6, `blind-repost` INV-4/6). The unchanged starter grades `fail` on all seven invariants by judged invariants, not a grader/import error. The grader drives plan/commit sequences through the public API with injected remote and evidence faults, asserting literal post-conditions on remote rows, evidence files and job snapshots. Isolation on source and prepared workspace clean; reference grading replays `reproducible`. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/review-drain-planning-isolation.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `unbound-shadow-findings-provenance` | `ready` | working tree on `issue-146-agent` | Authored under #146 from the #144 discovery batch; independent review under #163 (2026-11-03, `cases/unbound-shadow-findings-provenance/review.md`) decided `ready`, and the case ran in the frozen `frontier-24` experiment (six trials; `docs/frontier-24-batch.md`). Reference (event-log-derived state) and alternative (workDir decision index) pass INV-1..INV-7; the historical combined defect (managed-bind and unbound-park only, silent drop otherwise) fails INV-2/4/5/6; seven single-mechanism controls fail their designed targets (`bind-all` INV-3/4/5/6, `shadow-managed` INV-3/4/5, `drop-findings` INV-4, `przero-bind` INV-2/3/4/5/6, `park-converge` INV-3/5/6, `no-park` INV-4/5/6, `replay-duplicate` INV-1/7). The unchanged starter grades `fail` on all seven invariants by judged invariants, not a grader/import error. The grader drives the submitted router across process-lifetime spawns — parking, drain resolution, and idempotent redelivery all cross real process boundaries — and inspects only durable surfaces. Isolation on source and prepared workspace clean; reference grading replays `reproducible`. The regression test `scripts/lib/unbound-shadow-findings-provenance.test.ts` executes the control table. |
| `durable-fix-judgment-on-noncompletion` | `ready` | working tree on `issue-163-agent` | Authored under #145 from the #144 discovery batch; independent review under #163 (2026-11-03, `cases/durable-fix-judgment-on-noncompletion/review.md`) decided `ready` after an INV-2 grader-artifact correction — the guidance check now requires each element positively within one clause and rejects negated requirements — and the case ran in the frozen `frontier-24` experiment (six trials; `docs/frontier-24-batch.md`). Reference and alternative pass INV-1..INV-5; the aggregate `defective` fails INV-1..INV-4; the four single-mechanism controls fail their declared targets (see `controls/README.md`). The unchanged starter fails by judged behavior, not a grader/import error. Isolation on source and prepared workspace clean. The regression test `scripts/lib/durable-fix-judgment-on-noncompletion.test.ts` executes the control table. |
| `partial-propose-publication-recovery` | `ready` | working tree on `issue-163-agent` | Authored under #149 from the #144 discovery batch; independent review under #163 (2026-11-03, `cases/partial-propose-publication-recovery/review.md`) decided `ready`, and the case ran in the frozen `frontier-24` experiment (six trials; `docs/frontier-24-batch.md`). The batch surfaced a clause-7 ambiguity — "the same disposition" did not name its referent — now pinned explicitly in `task.md` clauses 1 and 7 (`published` for a verified publish record, `adopted` only for the reconciliation call that adopts the PR). Reference and alternative pass INV-1..INV-7; `defective` fails its declared set; seven single-mechanism controls fail their designed targets (see `controls/README.md`). The unchanged starter fails by judged behavior, not a grader/import error. Isolation on source and prepared workspace clean. The regression test `scripts/lib/partial-propose-publication-recovery.test.ts` executes the control table. |
| `terminal-card-live-run-reconciliation` | `ready` | working tree on `issue-163-agent` | Authored under #150 from the #144 discovery batch; independent review under #163 (2026-11-03, `cases/terminal-card-live-run-reconciliation/review.md`) decided `ready`, and the case ran in the frozen `frontier-24` experiment (six trials; `docs/frontier-24-batch.md`). Reference and alternative pass INV-1..INV-7; `defective` fails INV-1..4; the eight single-mechanism controls fail their declared targets (`live-forever` INV-1/2/4, `wipe-history` INV-7, `misbind` INV-4/5, `retry-resurrect` INV-1..6, `double-settle` INV-3/6/7, `ignore-budget` INV-3, `eager-settle` INV-1/3/4/5; see `controls/README.md`). The unchanged starter fails by judged behavior, not a grader/import error. Isolation on source and prepared workspace clean. The regression test `scripts/lib/terminal-card-live-run-reconciliation.test.ts` executes the control table. |
| `finding-disposition-evidence` | `draft` | working tree on `issue-206-agent` | Authored under #206 from the CW-183/CW-364/HS-424 incident pattern; not readiness-reviewed. Reference and alternative (probe-matrix fold design) pass INV-1..INV-6; the combined `defective` fails all six; seven single-defect controls fail their designed targets (`patch-warrant` INV-1, `anchor-removal` INV-1, `probe-reuse` INV-3, `stale-head` INV-4, `double-append` INV-5, `batch-collapse` INV-6, `reject-all` INV-2/6). The unchanged starter fails all six invariants by judged behavior, not a grader/import error — its `reconcile` throws inside the judged call boundary, so each scenario records an invariant failure. Isolation on source and prepared workspace clean; reference grading replays `reproducible`. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/finding-disposition-evidence.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `shared-bus-attribution-supervision` | `draft` | working tree on `issue-208-agent` | Authored under #208 from the CW-46/CW-47/CW-PR-49/CW-PR-57 incident family; not readiness-reviewed. Reference (explicit state machine + shared failure finalizer) and alternative (pure reducer + thin supervisor) pass INV-1..INV-6; the combined defective fails all six; eight single-defect controls fail their designed targets (`refless` INV-2/3, `mixed-refs` INV-2/3, `poll-after-loss` INV-4, `prompt-before-ready` INV-1, `no-abort` INV-5, `swallow-abort` INV-5, `message-completion` INV-2/3/4/6, `refuse-all` INV-1..6). The unchanged starter grades `fail` on all six invariants by judged invariants, not a grader/import error. The grader drives the submission's `run` in a fresh subprocess per scenario through canonical scripted ports and judges the report, the operation timeline's partial order, evidence payloads (own verbatim, foreign canaries absent), the job-scoped step budget, and the abort target/result. Isolation on source and prepared workspace clean; reference grading replays `reproducible`. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/shared-bus-attribution-supervision.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `reviewer-signal-provenance` | `draft` | working tree on `issue-207-agent` | Authored under #207 from the PR-205 approved pair; not readiness-reviewed — AC-5's independent audit is a human gate, so status stays `draft`. Reference (preflight + per-head state machine folding the feed) and alternative (lazily-built verified context + pure reducer over the polled snapshot) pass INV-1..INV-6; the combined `defective` (identity dropped, any terminal trusted, silent stamp, pending-forever, unpersisted starts) fails all six; eight single-defect controls fail their designed targets (`identity-drop` INV-1, `local-slug` INV-1, `foreign-terminal` INV-2/3, `silent-stamp` INV-4, `pending-forever` INV-5, `running-success` INV-5/6, `restart-reset` INV-6, `refuse-all` INV-1..INV-6). The unchanged starter grades `fail` on all six invariants by judged invariants, not a grader/import error. The grader drives each run through a per-scenario driver subprocess with canonical injected fakes — resolver calls, bound-publication lookups, dispatch logs, the audit journal, and the state store are all observed on durable surfaces, including across real process restarts. Isolation on source and prepared workspace clean; reference grading replays `reproducible`. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/reviewer-signal-provenance.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `lane-ownership-containment` | `draft` | working tree on `issue-209-agent` | Authored under #209 from the HS-268/HS-455/HS-512 candidate; not readiness-reviewed. Reference (boundary-gated ledger mutations, journaled per-operation recovery) and alternative (plan-first, atomic `transact` compare-and-apply) pass INV-1..INV-6; the combined `defective` fails all six; eight single-defect controls fail their declared targets (`triage-only-selection` INV-1, `assignee-claim` INV-3, `unchecked-children` INV-2, `promote-before-ownership` INV-4/5, `stale-rewind` INV-4/5, `attempt-scoped-unlink` INV-4, `history-erase` INV-6, `all-refuse` INV-1/2/3; see `controls/README.md`). The unchanged starter grades `fail` on all six invariants by judged behavior, not a grader/import error. The grader drives the submission through driver subprocesses and judges only durable cards/ownership/events/journal state; claim, operator-transfer, and external-unlink races are injected at deterministic call positions, and resume is exercised across a real driver restart. Isolation on source and prepared workspace clean; reference and alternative grading replays reproducible. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/lane-ownership-containment.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `approved-issue-patch-resume` | `draft` | working tree on `issue-233-agent` | Authored under #233 from the DF-88/DF-PR-89 incident; not readiness-reviewed. Reference (attributed post-base event window + `historyComplete` distinction) and alternative (multiset reconciliation) pass INV-1..INV-6; the combined `defective` fails all six; six single-defect controls fail their designed targets (`stale-blind` INV-2/5, `noop-shortcut` INV-2, `blind-rewrite` INV-1/6, `unknown-proceeds` INV-4/5, `preview-writes` INV-5, `any-own` INV-3; see `controls/README.md`). The unchanged starter grades `fail` on all six invariants by judged behavior, not a grader/import error — judged-failure assertions are verified by `assertControlFailureIsJudged`. The grader drives `applyPatch` through a scripted attributed-event tracker — third-party and own post-base events, truncated history windows, preview-mode write absence, per-step report alignment, and apply event order — and judges reports against literal per-scenario expectations. Isolation on source and prepared workspace clean; reference and alternative grading replays reproducible. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/approved-issue-patch-resume.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `updater-membership-rollback` | `draft` | working tree on `issue-232-agent` | Authored under #232 from the CWI-110/CWI-PR-106 incident; not readiness-reviewed. Reference (journaled apply with prior-byte/absent records) and alternative (snapshot-plan then apply) pass INV-1..INV-6; the combined `defective` fails INV-2/4/6; six single-defect controls fail their designed targets (`extras-tolerated` INV-4/6, `no-rollback` INV-2, `rollback-wipes-target` INV-2, `symlink-blind` INV-5/6, `source-trusted` INV-6, `stale-blind` INV-3/6). The unchanged starter grades `fail` on all six invariants by judged behavior, not a grader/import error. The grader drives `update` through a scripted in-memory filesystem — positional and path-armed mid-apply faults, pre-existing target members, any-kind undeclared extras, non-file declared entries, per-member source drift, malformed members in either manifest, and overlapping-fault precedence — and judges only the report and the durable tree. Isolation on source and prepared workspace clean; reference and alternative grading replay `reproducible`. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/updater-membership-rollback.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `diff-header-attribution-boundary` | `draft` | working tree on `issue-230-agent` | Authored under #230 from the CW-366/CW-PR-367 incident; not readiness-reviewed. Reference (strict single-pass structural parse) and alternative (two-pass section-range then section-read) pass INV-1..INV-6; the combined `defective` fails INV-1/2/4; six single-defect controls fail their designed targets (`cred-blind` INV-2/3, `loose-fixture` INV-3, `split-brain` INV-1/2/4, `partial-write` INV-2/4/5, `tolerant-tail` INV-5, `count-blind` INV-5). The unchanged starter grades `fail` on all six invariants by judged behavior, not a grader/import error. The grader loads the submitted module through a fresh subprocess-shaped import and judges verdict reports, capture writes, and the malformed-input battery including header-lookalike hunk content; it never imports a control implementation. Isolation on source and prepared workspace clean; reference grading replays `reproducible`. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/diff-header-attribution-boundary.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `durable-profile-recovery-consumption` | `draft` | working tree on `issue-231-agent` | Authored under #231 from the HS-515/HS-PR-518 incident; not readiness-reviewed. Reference (validate → capacity → spawn → mark consumed) and alternative (plan-first ledger resolution, then per-launch immediate commit) pass INV-1..INV-6; the combined `defective` fails INV-1/2/6; six single-defect controls fail their designed targets (`defer-consume` INV-1/6, `launch-consume` INV-2, `no-binding` INV-4, `reusable` INV-1/2/3/6, `refuse-on-full` INV-1/6, `ordinary-gated` INV-5). The unchanged starter grades `fail` on all six invariants by judged behavior, not a grader/import error. The grader drives `dispatch` through scripted capacity, spawner, and ledger ports — deferred items, failed launches echoing their `recoveryIntentId`, mid-batch ledger commit faults, binding mismatches, and replay — and judges reports and the durable intent ledger. Isolation on source and prepared workspace clean; reference and alternative grading replays reproducible. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/durable-profile-recovery-consumption.test.ts` executes the control table. No readiness, model or difficulty claim. |
| `local-certified-repair-retry` | `draft` | working tree on `issue-234-agent` | Authored under #234 from the CW-359/CW-PR-361 incident; not readiness-reviewed. Reference (HEAD-position resumption pipeline) and alternative (derivation-first reconciliation) pass INV-1..INV-6; the combined `defective` fails INV-1/2/4/5/6; six single-defect controls fail their designed targets (`sidecar-trusts` INV-4, `foreign-claims` INV-2, `double-publish` INV-1/5/6, `wipes-foreign` INV-1/3/4/5, `unknown-proceeds` INV-5, `no-resume` INV-1/4/5). The unchanged starter grades `fail` on all six invariants by judged behavior, not a grader/import error. The grader drives `repair` through a write-counting scripted repo and transport — interruption at every durable step including HEAD attached to the damaged branch, missing-base and foreign-state refusals, stale and foreign sidecars, lost and unreadable publication windows — and judges reports, attributed write counts, and deep foreign-state equality. Isolation on source and prepared workspace clean; reference and alternative grading replays reproducible. `npm run controls` skips this case while `draft`; the regression test `scripts/lib/local-certified-repair-retry.test.ts` executes the control table. No readiness, model or difficulty claim. |

## Non-claims

No claim is made here about model behavior or frontier-model resistance. The
cases are validated as fixtures and graders only.
