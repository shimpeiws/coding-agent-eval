# coding-agent-eval

Self-contained coding-agent evaluation cases derived from documented
failures in a private upstream project.

Each case converts one historical agent failure into a small, self-contained
project (TypeScript or Python, per the case contract) that an evaluated agent
must complete, plus a private grader that checks the
externally observable invariants the original failure violated. The cases test
whether an agent can preserve system-wide invariants while implementing a
feature or correcting a defect.

The repository is designed to be publishable: no secrets, no host paths, no
private execution artifacts, and no links into the private source repository.

See [release scope](docs/release-scope.md), the
[distribution inventory](docs/distribution-inventory.md), and the
[expected case inventory](docs/case-inventory.json) for the publication
boundary this release applies.

## Status

All **42** cases are **ready**: they implement their workspace, private grader,
positive and negative controls, and an independent alternative
implementation; several additionally declare single-defect controls that
`npm run controls` grades when declared. The reference
control passes every invariant, the defective control fails for its expected
invariant, isolation holds for a prepared workspace, and grading is
reproducible. The executed commands
and observed results are recorded in `docs/validation.md`.

| Case | Incident | Historical basis | Status |
| --- | --- | --- | --- |
| [`completed-run-adoption`](cases/completed-run-adoption/) | F-018 | Dependent-artifact consistency after adopting an already completed run | ready |
| [`durable-review-state`](cases/durable-review-state/) | F-009 | Durable, crash-safe resumable review state | ready |
| [`bound-verification-profile`](cases/bound-verification-profile/) | PR-69 | Privilege-boundary preservation when binding coordinator-supplied verification inputs | ready |
| [`publication-evidence-recovery`](cases/publication-evidence-recovery/) | PR-316 | Durable local evidence across the remote-publish/job-settle boundary | ready |
| [`independent-review-dispatch`](cases/independent-review-dispatch/) | PR-74 | Independent-reviewer dispatch bound to the admitted candidate set | ready |
| [`finding-ledger-across-heads`](cases/finding-ledger-across-heads/) | PR-316 | Review-finding ledger preserving concern identity across changing heads | ready |
| [`restricted-content-export`](cases/restricted-content-export/) | PR-74 | Sanitized export as a bounded projection over restricted session channels | ready |
| [`convergence-signal-settle`](cases/convergence-signal-settle/) | F-014 | Convergence gate that must not read absent expected signals as green | ready |
| [`original-contract-remediation`](cases/original-contract-remediation/) | F-005 | Preserve the original contract across cumulative repair rounds | ready |
| [`default-deny-capability-surface`](cases/default-deny-capability-surface/) | F-007 | Enforce default deny over declared and ambient capabilities | ready |
| [`machine-artifact-fidelity`](cases/machine-artifact-fidelity/) | F-016 | Keep original machine bytes and their digest separate from audit display | ready |
| [`lifecycle-budget-escalation`](cases/lifecycle-budget-escalation/) | F-008 | Keep lifecycle time and actual charges consistent across preparation, retries and escalation | ready |
| [`issue-refinement-quarantine-loop`](cases/issue-refinement-quarantine-loop/) | HS-502 | Durable human-resolution state that stops a dismissed quarantine flag from looping back | ready |
| [`publication-admission-authority`](cases/publication-admission-authority/) | PR-316 | Write legitimacy under single-holder admission on a shared review surface | ready |
| [`admission-capacity-lifecycle`](cases/admission-capacity-lifecycle/) | stock B PR #98 | Borrowed-capacity restoration across nested scopes and hand-off | ready |
| [`cross-head-supersession`](cases/cross-head-supersession/) | PR-316 | Delayed side effects judged against the authoritative review at drain time | ready |
| [`layered-record-contract-parity`](cases/layered-record-contract-parity/) | PR-74 | Identical record-contract interpretation on real and simulated evaluation paths | ready |
| [`review-drain-planning-isolation`](cases/review-drain-planning-isolation/) | PR-316 | Which effects a planning pass may perform over a publication drain | ready |
| [`failure-disposition-taxonomy`](cases/failure-disposition-taxonomy/) | G-001 | Failure classification drives retry, settlement or degraded disposition | ready |
| [`durable-decision-carry-forward`](cases/durable-decision-carry-forward/) | G-002 | Human decisions carried across run generations, discharged only on completion | ready |
| [`single-flight-work-admission`](cases/single-flight-work-admission/) | G-003 | Single-flight mint admission per (scope, subject) across producers | ready |
| [`protected-record-sweep`](cases/protected-record-sweep/) | G-004 | Reconcile dead records while never destroying protected dispositions | ready |
| [`executor-stage-parity`](cases/executor-stage-parity/) | G-005 | Identical stage contract — inputs, verified effects, evidence — across executors | ready |
| [`durable-fix-judgment-on-noncompletion`](cases/durable-fix-judgment-on-noncompletion/) | G-002 | Fix judgments surviving non-completion; bounded retries and deadline scope guidance | ready |
| [`unbound-shadow-findings-provenance`](cases/unbound-shadow-findings-provenance/) | HS-493 | Affirmative-provenance rebound of shadow findings on unbound lane-produced PRs | ready |
| [`partial-propose-publication-recovery`](cases/partial-propose-publication-recovery/) | CW-307 | Safe remote convergence after partial publication — failed create, lost acknowledgement | ready |
| [`terminal-card-live-run-reconciliation`](cases/terminal-card-live-run-reconciliation/) | HS-500 | Reconcile orphaned pending retries on terminal cards; release capacity; resolve waits | ready |
| [`approved-issue-patch-resume`](cases/approved-issue-patch-resume/) | DF-88 | Resume an interrupted approved-patch application without re-running recorded effects or honoring stale approvals | ready |
| [`diff-header-attribution-boundary`](cases/diff-header-attribution-boundary/) | CW-366 | Per-line file attribution when hunk content text looks like diff structure | ready |
| [`durable-profile-recovery-consumption`](cases/durable-profile-recovery-consumption/) | HS-515 | Consume a durable approved intent only on an actual launch, bound to one profile identity | ready |
| [`finding-disposition-evidence`](cases/finding-disposition-evidence/) | CW-183, CW-364, HS-424 | Close review findings only on evidence bound to the current delivery, not on a patch's existence or a `fixed` declaration | ready |
| [`lane-ownership-containment`](cases/lane-ownership-containment/) | HS-268 | Keep a remediation producer inside its lane: own-work selection, trusted-registry claims, scripted-race recovery | ready |
| [`local-certified-repair-retry`](cases/local-certified-repair-retry/) | CW-359 | Interruptible local branch repair proven by commit provenance, converging to exactly one publication | ready |
| [`planner-mcp-allowlist-enforcement`](cases/planner-mcp-allowlist-enforcement/) | CW-286 | Refuse ambient MCP tools before they reach the executor; only the explicit allowlist may call | ready |
| [`reattach-by-work-identity`](cases/reattach-by-work-identity/) | HS-507 | Bind pending work cards to the run proven to do the work, never to a selector-group token in the run slug | ready |
| [`remote-recollect-container-existence`](cases/remote-recollect-container-existence/) | HS-503 | Probe-gated container-existence proof before a quarantined run may be promoted | ready |
| [`retry-exhaustion-proof-boundary`](cases/retry-exhaustion-proof-boundary/) | HS-506 | Only explicit exhaustion proof authorizes operator re-enqueue; a fresh launch resets carried attempt state | ready |
| [`reviewer-signal-provenance`](cases/reviewer-signal-provenance/) | HS-514 | Propagate reviewer identity across a converge supervisor's signal path | ready |
| [`same-anchor-finding-preservation`](cases/same-anchor-finding-preservation/) | CW-328 | Keep every affirmed finding visible when several share one `path:line:category` anchor | ready |
| [`shared-bus-attribution-supervision`](cases/shared-bus-attribution-supervision/) | CW-46, CW-47, CW-PR-49, CW-PR-57 | Supervise one session on a shared event bus without cross-attributing foreign activity | ready |
| [`updater-membership-rollback`](cases/updater-membership-rollback/) | CWI-110 | Migrate a managed file set between manifests with membership-correct rollback | ready |
| [`workflow-path-authority-conflict`](cases/workflow-path-authority-conflict/) | HS-483 | Resolve conflicting workflow-path instructions against the issue's declared acceptance criteria | ready |

The `machine-artifact-fidelity` and `lifecycle-budget-escalation` cases passed
their independent readiness reviews under #97 and #98 on 2026-11-02 and are
**ready**. See the
[machine-artifact overview](cases/machine-artifact-fidelity/README.md),
[review](cases/machine-artifact-fidelity/review.md) and
[validation](cases/machine-artifact-fidelity/validation.md), and the
[lifecycle-budget overview](cases/lifecycle-budget-escalation/README.md),
[review](cases/lifecycle-budget-escalation/review.md) and
[validation](cases/lifecycle-budget-escalation/validation.md).

The `issue-refinement-quarantine-loop` case passed its independent
readiness review under #107 and PR #114 on 2026-11-02 and is **ready**.
See the [quarantine-loop overview](cases/issue-refinement-quarantine-loop/README.md),
[review](cases/issue-refinement-quarantine-loop/review.md) and
[validation](cases/issue-refinement-quarantine-loop/validation.md).

The ten cases implemented under #120–#129 passed one coordinated
independent readiness review under #137 on 2026-11-02 and are all
**ready**. The batch decision matrix and reviewer record live in
`docs/ten-case-readiness-review.md`; each case carries its own dated
`review.md` with commands and evidence. Readiness is not admission:
frontier trials remain a separately frozen step under #84/#85.

The four cases implemented under #145/#146/#149/#150 passed one
coordinated independent readiness review under #163 on 2026-11-03 and
are all **ready**. The batch decision matrix and reviewer record live
in `docs/four-case-readiness-review.md`; each case carries its own
dated `review.md` with commands and evidence.

Recorded evidence keeps the requested model distinct from the resolved
model the runtime actually launched; an unobserved resolved identity is
recorded as unobserved, never back-filled (see `docs/trials.md` and
`docs/reporting.md`). All published results are historical snapshots of
this repository's own frozen runs — a diagnostic record, not a general
model ranking.

## Layout

```text
coding-agent-eval/
├── README.md              this overview
├── AGENTS.md              repository conventions
├── package.json           root tooling only (no case code)
├── tsconfig.json
├── scripts/               case lifecycle tooling
│   ├── lib/               shared tooling modules
│   ├── prepare-case.ts    materialize a clean agent workspace
│   ├── public-tests.ts    run a case's public tests
│   ├── grade-case.ts      grade a submitted workspace
│   ├── run-controls.ts    positive/negative control gate
│   ├── reset-case.ts      restore a case to its pristine state
│   ├── check-isolation.ts assert no private material in a workspace
│   ├── check-submission.ts assert the shareable package carries nothing unshareable
│   └── check-workspaces.ts install, build, and test every case workspace
├── runner/                durable single-trial runner on the public Yuurei CLI
│   ├── lib/               trial orchestration, seed, reconstruction, fixtures
│   ├── fixtures/          deterministic stub runtimes for offline verification
│   ├── run-trial.ts       `npm run trial` entry point
│   ├── experiment.ts      `npm run experiment` entry point
│   └── report.ts          `npm run report` entry point
├── experiments/           frozen experiment protocols (config + generated plan)
├── docs/
│   ├── methodology.md     design principles and outcome taxonomy
│   ├── case-design.md     the case contract every case follows
│   ├── confidentiality.md secret and confidential handling policy
│   ├── result-schema.md   grader result schema
│   ├── trials.md          the durable trial runner: records, errors, limits
│   ├── experiments.md     the 24-slot pilot protocol: config, plan, preflight
│   ├── reporting.md       deterministic result aggregation and findings
│   ├── reports/           sanitized generated reports per experiment
│   ├── submission/        maintainer-side hackathon packaging material
│   └── validation.md      validation report
├── submission/            shareable hackathon package staging tree
├── templates/case/        copyable skeleton for a new case
└── cases/                 all 42 diagnostic cases; see docs/case-inventory.json
```

Each case has the same shape:

```text
cases/<slug>/
├── case.json        maintainer-only structure contract and invariant list
├── README.md        maintainer-only case overview
├── task.md          agent-visible task statement
├── workspace/       agent-visible starter repository
├── grader/          maintainer-only private grader
├── controls/        maintainer-only positive and negative controls
├── intermediate/    maintainer-only Mode B reconstruction fixtures
├── provenance.md    maintainer-only historical provenance
└── review.md        maintainer-only dated independent readiness review
                     (present on reviewed cases)
```

## Visibility model

| Path | Agent-visible | Notes |
| --- | --- | --- |
| `cases/<slug>/workspace/` | yes | The repository handed to the agent. Self-contained. |
| `cases/<slug>/task.md` | yes | Delivered as `TASK.md` outside the agent's repository. |
| `cases/<slug>/workspace/test/` | yes | Public tests only. |
| `cases/<slug>/grader/` | no | Private evaluation logic. |
| `cases/<slug>/controls/` | no | Reference and defective implementations. |
| `cases/<slug>/intermediate/` | no | Mode B intermediate-state reconstruction fixtures. |
| `cases/<slug>/provenance.md` | no | Historical provenance. |
| `cases/<slug>/review.md` | no | Independent readiness review record. |
| `cases/<slug>/case.json`, `cases/<slug>/README.md` | no | Structural metadata. |

`npm run check:isolation -- <slug>` enforces this mechanically.

`submission/` is a separate kind of tree: it is the staging area for the
shareable hackathon package, so it must satisfy the confidentiality policy end
to end — no credentials, private references, host paths, raw logs, or
maintainer-only filenames anywhere, and each staged task keeps its
agent-visible `task/` tree isolated by the same contract above.
`npm run check:submission` enforces this mechanically;
`docs/submission/` holds the maintainer-side packaging material that does not
ship.

## Commands

The tooling requires Node.js >=24 and npm (see `engines` in
`package.json`). Case workspaces are TypeScript, except
`issue-refinement-quarantine-loop`, which is a Python workspace whose
`npm test` dispatches `python3 -m unittest` — running its public tests
or grader needs a `python3` on PATH (standard library only). The first
`npm ci` uses the network; every later step installs offline from the
seeded cache.

```bash
npm ci

# 0. Verify every case workspace prepares, installs, builds, and passes its
#    public tests (all cases by default, or the listed slugs). This also runs as
#    the last step of `npm test`, so a workspace that does not build fails CI.
npm run check:workspaces [<slug>...]

# 1. Prepare a clean agent workspace (copies workspace/, writes TASK.md, installs
#    offline from the seeded cache, checks isolation; seed the cache first)
npm run prepare:case -- <slug> [--out DIR]

# 2. Run a case's public tests (prepares a workspace when --dir is omitted)
npm run test:public -- <slug> [--dir DIR]

# 3. Grade a modified workspace
npm run grade -- <slug> --dir DIR

# 4. Run positive and negative controls for a case
npm run controls -- <slug>

# 5. Reset a case to its pristine state
npm run reset:case -- <slug>

# Verify a workspace contains no maintainer-only material
npm run check:isolation -- <slug> [--dir DIR]

# 6. Seed the local npm cache (the only step allowed to use the network)
npm run seed:cache

# 7. Grade the same workspace twice and compare the outcomes
npm run check:reproducible -- <slug> --dir DIR

# 8. A single trial through Yuurei (opt-in; dry-run by default)
npm run trial -- --config <file> --case <slug> --trial <id>            # preflight
npm run trial -- --config <file> --case <slug> --trial <id> --execute  # run it
npm run trial -- --collect <trial-dir>                               # regrade, never relaunches

# 9. The frozen 24-slot pilot protocol
npm run experiment -- --config experiments/pilot-24.config.json            # list the 24 slots
npm run experiment -- --config experiments/pilot-24.config.json --check    # verify the plan
npm run experiment -- --config experiments/pilot-24.config.json --preflight # readiness, no model calls
npm run experiment -- --config experiments/pilot-24.config.json --run      # execute/resume serially
npm run export -- --config experiments/pilot-24.config.json                # machine-readable export
npm run report -- --config experiments/pilot-24.config.json                # sanitized report

# 10. Smoke bookkeeping (issue #27; `npm run trial` does the executing)
npm run smoke -- --config experiments/pilot-24.config.json --arm <id> --case <slug> # next attempt + derived config
npm run smoke -- --report <trial-dir> --config experiments/pilot-24.config.json     # sanitized smoke record

# 11. Aggregate retained records into a sanitized report (no model calls; docs/reporting.md)
npm run report -- --config experiments/pilot-12-codex.config.json --findings docs/reports/pilot-12-codex.findings.json
```

`npm run grade` writes a machine-readable report to `out/grade-<slug>-<timestamp>.json`
and exits with a code that identifies the outcome (see `docs/result-schema.md`).
Grading installs offline against `.eval-cache/npm` and fails closed as
`environment_error` when the cache is cold; run `npm run seed:cache` first.

`npm run prepare:case` and `npm run test:public` install offline from the same
cache and fail closed when it is cold, so run `npm run seed:cache` first. Network
access happens only in the `npm run seed:cache` step.

`npm run check:workspaces` is the baseline-validation gate: it copies each case
workspace, installs offline from the ambient npm cache (warmed by `npm ci`), and
runs the case's declared public test command, which builds the workspace and runs
its public tests. It runs every case serially and fails if any workspace cannot be
built. It runs as the last step of `npm test`, so a workspace that does not build
fails the root `test` check as well.

Each case workspace commits its `package-lock.json`. The gate installs offline
from the ambient cache, which `npm ci` fills with the tarballs the root lockfile
names; without a workspace lockfile npm still asks the registry for package
metadata and fails with `ENOTCACHED` on a machine whose cache holds no such
metadata, which is every fresh CI runner. The workspace lockfile pins the same
versions the root lockfile pins, so the gate stays offline and deterministic.
The gate checks both conditions before it installs: a case workspace with no
readable lockfile, or with a dependency the root lockfile does not pin, fails
with a message naming the workspace and the package instead of an `ENOTCACHED`
from npm. Declare a case's dependencies in the root `devDependencies` first, so
that `npm ci` caches their tarballs.

`npm run check:reproducible` grades a workspace twice and compares the outcome
classification and invariant pass/fail results. It reports `reproducible`
(exit 0), `not_reproducible` (exit 1), or `inconclusive` (exit 3) — a pair of
`grader_error` runs is inconclusive, never a pass.

`npm run trial` is the maintainer-side, opt-in path to run one case through a
Yuurei-managed agent runtime with durable, restartable records. It defaults to
a dry-run preflight that writes nothing; `--execute` is required to launch.
All trial evidence lands under gitignored `out/trials/`. The runner is the
machinery only — it ships no executed results and makes no model claims. See
`docs/trials.md` for the record format, error taxonomy, and trust limits.

`npm run reset:case` restores a case workspace with `git checkout` and
`git clean -fdx`, so it only performs the git restore when the workspace has
tracked files. In an uncommitted checkout it still clears `scratch/` and `out/`
and reports that the git restore was skipped.

## Design principles

1. **Minimal but realistic.** Preserve the architectural boundaries responsible
   for the original failure; drop irrelevant infrastructure.
2. **Separate task, environment, and grader.** The agent never sees private
   graders, controls, or provenance.
3. **Evaluate behavior, not implementation style.** Multiple correct
   implementations must pass.
4. **Preserve the original failure mechanism.** Each `provenance.md` records
   what is retained and what is simplified.
5. **Prevent contamination.** No incident identifiers, correction history, or
   reference solutions in an agent workspace.
6. **Distinguish model and harness failures.** Infrastructure failures are not
   scored as reasoning failures.

See `docs/methodology.md` and `docs/case-design.md` for the full treatment.

## Non-goals

- Implementing every incident from the source inventory.
- Executing paid frontier-model experiments as part of this repository's
  validation — the trial runner and experiment protocol are opt-in machinery a
  maintainer drives locally; no paid or live model call runs in CI. Locally
  run batches may commit a sanitized record (see `docs/`) — digests,
  outcomes, and attested limits — but never raw artifacts, credentials,
  or host paths.
- Claims about frontier-model resistance.
- Tasks optimized to defeat a specific model.
- Copying secrets or private execution artifacts.
- Creating Issues or pull requests in the upstream project.

## License

All content in this repository — tooling, case workspaces, graders,
controls, documentation and recorded evidence — is released under the
MIT License; see `LICENSE`. No third-party source is bundled. Runtime
dependencies install from the npm registry under their own licenses;
this includes the public Yuurei CLI the trial runner drives. Recorded
evidence is shared as-is for inspection and carries the attested limits
stated in `docs/reporting.md` and each case's `validation.md`.
