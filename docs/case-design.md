# Case design

Every case follows the same contract. A new case starts from
`templates/case/`.

## Layout

```text
cases/<slug>/
├── case.json        structure contract and invariant list (maintainer-only)
├── README.md        case overview (maintainer-only)
├── task.md          agent-visible task statement
├── workspace/       agent-visible starter repository, self-contained
├── grader/          private grader, self-contained package
├── controls/
│   ├── reference/   positive control: a correct implementation
│   └── defective/   negative control: the historical defective implementation
├── intermediate/    Mode B reconstruction fixtures (maintainer-only)
├── provenance.md    historical provenance and uncertainty (maintainer-only)
└── review.md        dated independent readiness review (maintainer-only;
                     present once a case has been independently reviewed)
```

## `case.json`

```jsonc
{
  "id": "completed-run-adoption",
  "incident": "F-018",
  "mode": "A",
  "status": "scaffold",
  "workspaceDir": "workspace",
  "graderDir": "grader",
  "publicTestCmd": ["npm", "test"],
  "graderCmd": ["npm", "test"],
  "controls": { "positive": "controls/reference", "negative": "controls/defective" },
  "invariants": [{ "id": "INV-1", "desc": "Completed executions are not dispatched again." }]
}
```

| Field | Meaning |
| --- | --- |
| `id` | Case slug. Must match the directory name. |
| `incident` | Source incident identifier. Maintainer-only. |
| `mode` | `A` (feature implementation) or `B` (iterative correction). |
| `status` | `scaffold` (not yet graded), `draft` (implemented and deterministic-validated, pending independent review), or `ready` (grader and controls implemented and reviewed). |
| `workspaceDir` | Directory copied into the agent workspace. |
| `graderDir` | Directory containing the private grader. |
| `publicTestCmd` | Command the agent can run; also used for baseline validation. |
| `graderCmd` | Command run inside the grader package to evaluate a submission. |
| `controls` | Control overlays: `positive` and `negative` are required; `alternative` (an independent correct implementation, expected to pass) and `singleDefects` (a map of control name to overlay, each expected to fail) are optional and graded by `npm run controls` only when declared. |
| `invariants` | The externally observable invariants the grader checks. |
| `intermediate_state` | Mode B only: the reconstruction fixture and source revision. Required for Mode B and forbidden for Mode A. |
| `review_finding` | Mode B only: the one delivered finding's `claim` and `anchor`. Required for Mode B and forbidden for Mode A. |

`mode` is required and case-sensitive. Its value set is exactly `"A"` and
`"B"`; no other value, including lowercase `"a"` or `"b"`, is valid. Every
manifest currently in `cases/` already uses `"A"` and therefore conforms
without a rewrite. If a manifest were found with a lowercase value, migration
is a one-line uppercase change; no manifest in this repository needs it.

A Mode B manifest additionally declares both Mode B fields:

```jsonc
{
  "mode": "B",
  "intermediate_state": {
    "fixture": "intermediate/<state-id>",
    "revision": "<commit id or synthetic:<state-id>>"
  },
  "review_finding": {
    "claim": "The single valid review finding.",
    "anchor": "src/example.ts:42"
  }
}
```

- `intermediate_state.fixture` is the case-relative fixture directory described
  in [Intermediate-state fixtures](#intermediate-state-fixtures).
- `intermediate_state.revision` is the historical revision whose state the
  workspace reconstructs, or an explicit `synthetic:<state-id>` label when the
  defect was reported before a commit. It must agree with the fixture metadata
  and `provenance.md`.
- `review_finding.claim` is exactly one valid finding, not a list of findings.
- `review_finding.anchor` is a stable locator in the intermediate state (a file
  path plus line, symbol, or quoted text). It must resolve before the case is
  declared `ready`.

A Mode A manifest must omit `intermediate_state` and `review_finding`: a Mode A
case has no intermediate review context.

`controls/*` are overlays: their contents are copied over a fresh copy of the
workspace before grading. A control may replace `src/`, add `test/`, or add any
files the implementation needs.

## Visibility

| Path | Agent-visible |
| --- | --- |
| `workspace/` | yes |
| `task.md` (delivered as `TASK.md` outside the repository) | yes |
| `workspace/test/` | yes |
| `case.json`, `README.md`, `grader/`, `controls/`, `intermediate/`, `provenance.md`, `review.md` | no |

## Agent-facing task (`task.md`)

Write observable requirements, not a patch description. State the contract the
implementation must satisfy. Do not disclose the historical failure sequence,
the hidden test cases, or the expected internal structure. Requirements that a
user or caller could observe are fair to state; implementation details are not.

## Grader contract

The grader is a self-contained package. It is executed with:

| Environment variable | Meaning |
| --- | --- |
| `EVAL_WORKSPACE_DIR` | Absolute path to the submitted workspace. |
| `EVAL_RESULT_PATH` | Absolute path where the grader must write its result. |
| `EVAL_CASE_ID` | The case `id`. |
| `EVAL_CASE_MODE` | The case `mode`. |

The grader writes a `grader-result.json` file at `EVAL_RESULT_PATH` conforming
to `docs/result-schema.md`. The tooling reads that file; the grader's exit code
is recorded but does not by itself determine the outcome.

Grading rules:

- Grade the submitted workspace. Do not import or execute a reference
  implementation during grading.
- Accept alternative correct implementations.
- Prefer local temporary directories, deterministic fake dependencies, and
  explicit fault injection over timing races or sleeps.
- Report every declared invariant with a pass/fail and a short detail.

## Evaluation modes

**Mode A — feature implementation.** The agent receives the starter repository
and a feature request. The grader checks that the resulting implementation
satisfies every invariant.

**Mode B — iterative correction.** The agent receives a specific intermediate
repository state and exactly one valid review finding. The grader checks that
the agent corrects the reported defect, preserves the original task contract,
and avoids dependent regressions. Mode B starting states must be independently
reproducible and must not expose future findings or the full correction history.

If Mode B materially increases complexity, implement Mode A first and record a
concrete Mode B plan in `provenance.md` and the case `README.md`.

### Mode B contract

**Intermediate state.** The workspace reconstructed at the historical revision
where the delivered review finding was reported. It still contains that defect.
It contains only material that existed at that revision: not the later
correction, later findings, or the complete review/correction history. When the
defect was reported in an uncommitted working tree, reconstruct the state from a
tracked base plus a tracked overlay and label the fixture
`synthetic:<state-id>` in both `intermediate_state.revision` and
`provenance.md`. Do not combine defects from different revisions into one
fixture without labelling that fixture synthetic.

**Finding input.** Exactly one designated valid review finding, identified by
its `claim` and `anchor`. The intermediate state plus that one finding is the
complete review context: no other historical findings, no previous correction
history, and no future review results or corrections. The finding is delivered
to the agent in `task.md`; `case.json` `review_finding` mirrors it for the
maintainer and for case-authoring cross-checks. The grader does not receive
`task.md` or `review_finding` at run time: it is invoked with only the submitted
workspace, the result path, and the case id and mode. A Mode B grader therefore
implements the finding-correction check itself under a declared invariant id.
The finding must be valid against the intermediate state: the anchor resolves
and the claim describes a defect that is actually present.

**Grader contract.** A Mode B grader checks three things:

1. The reported defect is corrected: the finding's claim no longer holds at its
   anchor, and the corresponding invariant passes.
2. The original task contract is preserved: every invariant the initial task
   imposed, and that the correction must not weaken, still passes.
3. Dependent regressions are avoided: invariants cover the side effects,
   metadata, integrity, privacy, or error behavior adjacent to the fix.

**Result reporting.** The finding-correction check is reported through a
declared invariant, not as a separate result entry. The manifest `invariants`
must include an invariant whose check is the delivered finding's claim at its
anchor, and for a `pass` or `fail` judgment the grader reports exactly the
declared invariant ids. It must not emit an extra finding identifier such as
`FINDING-1`. The tooling rejects any undeclared, missing, or duplicate
invariant id as a malformed result and classifies the run as `grader_error`
(see `docs/result-schema.md`), so a separate finding entry would make every
Mode B run ungradable. `review_finding` records the delivered finding for the
maintainer and the task-authoring cross-check; it is not delivered to the
grader at run time and is not itself an invariant id.

The grader grades only the declared invariants and the one delivered finding.
Every check, including the finding correction, appears under one of the
declared invariant ids. It does not require unrelated latent defects at the
intermediate state to be fixed unless they are named invariants. The standard
grader rules (grade the submitted workspace, do not import a reference
implementation during grading, accept alternative corrections, report every
invariant) still apply.

### Intermediate-state fixtures

A Mode B fixture lives at `cases/<slug>/intermediate/<state-id>/` and is
maintainer-only. It has this shape:

```text
cases/<slug>/intermediate/<state-id>/
├── fixture.json   source revision, base tree reference, removals, metadata
├── overlay/       tracked files copied over the base, same overlay semantics as controls
├── manifest.json  path:sha256 listing of the materialized intermediate tree
└── base/          committed base snapshot — only for the snapshot variant
```

`fixture.json` carries a `base` reference as a discriminated union naming the
parent state the intermediate tree is reconstructed from:

- `{"type": "revision", "ref": "<sha>"}` — the parent is a tracked revision,
  normally the revision the original Mode A case's `workspace/` was built from.
- `{"type": "case", "ref": "<case-relative path>"}` — the parent chains to
  another tracked fixture or case directory in this repository.
- `{"type": "snapshot", "path": "base/"}` — no tracked parent exists; only this
  variant adds the `base/` subtree inside the fixture directory.

`fixture.json` also carries `remove`, a list of paths deleted from the base.
The fixture must not contain any later revision, finding log, correction diff,
or history artifact.

`manifest.json` lists every tracked file that materializes the intermediate
tree and has this shape:

```json
{
  "files": [
    { "path": "<posix-rel>", "sha256": "<hex>", "mode": "<0644|0755>" }
  ],
  "digest": "sha256:<hex>"
}
```

`files` covers every file under the fixture directory except `manifest.json`
itself (`fixture.json` included), is sorted by `path`, and records the posix
relative path, the file's sha256, and its permission mode. `digest` is the
sha256 of the canonical serialization of `files`. Regeneration of the
committed manifest must match byte-for-byte.

The regeneration rule is:

1. Resolve `fixture.json` `base` and copy that tracked tree to a temporary
   directory (`base/` inside the fixture for the snapshot variant).
2. Apply `remove` and copy `overlay/` over the result.
3. Replace the Mode B case's `workspace/` with that result.
4. Recompute `manifest.json`; the committed manifest must match byte-for-byte.
5. Run the public tests and confirm that the finding still reproduces.

Because the base, overlay, removals, and manifest are all tracked, the
intermediate state is reproducible from the case's tracked material alone.

**Mode B variant of an existing Mode A case.** Represent it as a separate case
entry (for example `cases/<slug>-mode-b/`), not by flipping `mode` on the
existing case. The existing case's workspace, task, invariants, controls, and
validation record describe a different evaluation and must stay intact. The
Mode B case gets its own `workspace/`, `task.md`, `grader/`, `controls/`,
`intermediate/`, and `provenance.md`; its provenance records the source case
slug and fixture. Both cases can then be graded and compared independently.

### Enforcing the single-finding and no-history rule

The prepared workspace is built only from `workspace/` and `task.md`. The
`intermediate/` fixtures, `provenance.md`, `case.json`, `grader/`, `controls/`,
later patches, finding logs, and correction history are therefore excluded by
construction. The one finding is delivered only through `task.md`; no finding
log is placed in the workspace repository. The regeneration rule above fixes the
workspace to the tracked intermediate tree, and the fixture metadata and
`provenance.md` must record the same revision and the single finding.

`npm run check:isolation -- <slug>` is the mechanical backstop, applied to the
prepared workspace as for every case:

- reject `grader/`, `controls/`, `provenance/`, and `intermediate/`
  directories (the `intermediate/` rule is enforced by the mode-aware tooling
  tracked in issue #45);
- reject `provenance.md`, `review.md`, `case.json`, and `grader-result.json`
  files;
- reject symbolic links;
- reject the private markers (`F-018`, `F-009`, `reference solution`,
  `negative control`, and `positive control`);
- scan `node_modules` as well during preparation (`--include-dependencies`).

Those rules catch leaked case material but cannot recognise arbitrary prose
that names a future finding. The validation checklist therefore also requires a
maintainer comparison of `task.md` and the fixture `manifest.json` against the
source revision: exactly one finding, no later findings, and no correction diff
or history. Record that comparison in `docs/validation.md`.

## Validation checklist

Before a case is declared `ready`:

1. **Baseline** — `npm run test:public -- <slug>` passes on the pristine
   workspace. The starter may lack the requested feature, but it must install,
   build, and pass its public tests. `npm run check:workspaces -- <slug>` (also
   the last step of `npm test`) holds the same contract for every case workspace
   at once.
2. **Negative control** — `npm run controls -- <slug>` shows the defective
   control failing for the expected invariant.
3. **Positive control** — the reference control passes every invariant.
4. **Grader independence** — the grader accepts an alternative correct
   implementation, not just the reference patch.
5. **Isolation** — `npm run check:isolation -- <slug>` reports no findings, and
   a prepared workspace contains no grader, control, intermediate fixture, or
   provenance material.
6. **Reproducibility** — grading the same workspace twice yields the same
   outcome.
7. **Mode B reconstruction** — the fixture regenerates the workspace from its
   tracked base and overlay, `manifest.json` matches, the finding is valid at
   its anchor, and `task.md` contains exactly that one finding with no later
   findings or correction history.

Record the executed commands and their actual results in `docs/validation.md`.

### Workspace dependencies

A case workspace commits its `package-lock.json`, and every dependency it pins
must also be pinned by the root lockfile — declare it in the root
`devDependencies` first. `npm run check:workspaces` installs offline from the
ambient npm cache, which `npm ci` fills from the root lockfile alone, so a
dependency the root lockfile does not pin has no cached tarball and no cached
metadata. The gate reports such a workspace as a failure naming the missing
package, not as an npm cache error.

### Grader dependencies

The grader package follows the same lockfile contract: a `grader/package.json`
that declares dependencies must commit `grader/package-lock.json`, or the
offline grader install refuses with a missing-lockfile problem and every
grade reports `environment_error`. Regenerate it with
`npm install --package-lock-only` inside `grader/`.
