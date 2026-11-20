# The 24-slot pilot protocol

`experiments/` freezes exploratory experiments. The first is **pilot-24**:
four cases × two frontier configurations × three fresh trials = **24 slots**.
A derived single-arm batch, **pilot-12-codex**, is documented in its own
section below. The protocol is the artifact: it fixes what will be run
before any trial exists, so the choice of cases, arms, bounds, and order
can be reviewed on its own and a later reader can tell "the protocol said
X" from "the run happened to do X."

This document is the protocol's companion: what the config means, how the
plan is generated and checked, what preflight does and deliberately does not
do, and the limits on what results can claim.

## The frozen configuration

`experiments/pilot-24.config.json` is schema-validated by
`runner/lib/experiment.ts` (`npm run experiment -- --config <file>` prints the
full slot list without writing anything or contacting a runtime). Fields that
matter:

| Field | Value | Why |
| --- | --- | --- |
| `cases` | `completed-run-adoption`, `durable-review-state`, `bound-verification-profile`, `publication-evidence-recovery` | Four `ready` cases with distinct failure mechanisms. |
| `configurations` | `frontier-a` (claude-code / `claude-sonnet-4-5-20250929`) and `frontier-b` (codex / `gpt-6-sol`) | Two explicitly pinned frontier arms. |
| `repetitions` | 3 | Fresh trials — never replays. |
| `expected_slots` | 24 | `cases × configurations × repetitions`; a dropped slot fails validation. |
| `concurrency` | 1 | Serial execution only. |
| `retries` | 0 | No automatic retry — an invalid attempt is journaled and replaced deliberately, never silently rerun. |
| `agent_timeout_ms` | 1800000 (30 min) | A bound must exist; `null` is rejected. |
| `isolation` | `level1` | Yuurei's config/environment isolation — see *Limits* below. |
| `npm_cache` | `ambient` | Offline dependency bootstrap via a host npm cache. |
| `yuurei_version` | `1.3.0` | The pinned devDependency the protocol is proven against. |
| `retention` | `out/experiments/pilot-24`, 2 GiB free | Local, gitignored evidence + journal; preflight checks headroom. |

Per-arm fields declare `provider_endpoint`, the exact `model` id/snapshot
(floating aliases like `latest` are rejected), `reasoning`, `token_limits`,
`permissions`, `network`, `clean_session`, and the `forward_env` credential
*names*. Where the public `yuurei run` definition exposes no knob (reasoning
effort, output-token bounds, tool allowlists), the field is recorded
explicitly as `null` with a note rather than silently omitted — a reader sees
"not settable through this interface," not "not considered." A config that
declares a non-null value for one of these is accepted, but the plan names
it under the arm's `unenforced` list — recorded intent, never an advertised
bound.

An arm may instead select a yuurei auth-file bridge via `credential_bridge`
(`codex-auth-file`, `opencode-auth-file`, each bound to its owning runtime).
The bridge copies the runtime's interactive-login file into the cell for the
run and scrubs the copy afterward — the real file is never modified. This is
the mechanism for runtimes authenticated by an interactive login rather than
a provider API key. The two credential mechanisms are different confound
surfaces: an env key and a copied auth file are not the same auth context,
and the plan's `confounds` list records when arms differ on this field.

## Plan generation

```bash
npm run experiment -- --config experiments/pilot-24.config.json --plan
```

writes `experiments/pilot-24.plan.json`. The plan is **deterministic**: it
carries no timestamps, so regenerating produces byte-identical content given
the same config and case trees. It pins, per case, the case-tree digest, the
grader-tree digest, and the task SHA-256 — the task/grader versions every
slot is bound to. It fixes the serial order (repetition-major, then case,
then arm). With this fixed order the arms occupy *different* positions —
each case runs frontier-a immediately before frontier-b, so arms do not
share a position distribution and slow environmental drift can correlate
with an arm. That correlation is a recorded confound of this protocol, not
a hidden assumption: the plan lists it in `confounds` rather than claiming
it away. The plan also records every other inter-arm confound it can
detect plus the isolation-residual-visibility note.

```bash
npm run experiment -- --config experiments/pilot-24.config.json --check
```

regenerates and compares — a stale committed plan is a hard failure.

Slot ids are stable and never reused: `pilot-24/<case>/<arm>/r<rep>`.

## Preflight

```bash
npm run experiment -- --config experiments/pilot-24.config.json --preflight
```

validates, in order: the config itself, the pinned yuurei version, each case
(manifest parses, workspace isolation scan clean, workspace and grader
dependencies resolve only from the registry so offline installs can succeed),
the npm cache route, retention-dir writability and free space, and each arm's
runtime availability — via `yuurei doctor --json`, which reports `installed` /
`version` / `versionSupported` / `authUsable` per runtime.

**Preflight performs no paid generation and reads no credential value.** Auth
is discovered as a boolean state, exactly what `doctor` reports; `forward_env`
entries are names only. An arm that is not ready blocks the verdict (exit 3)
and says why — nothing is substituted, downgraded, or purchased.

`doctor` checks environment credentials only, so for an arm on an auth-file
bridge preflight supplements it: it checks that the bridge's source file
exists under the operator's HOME (`~/.codex/auth.json`,
`~/.local/share/opencode/auth.json` — never the file's contents) and reports
it as `auth_file_present`/`auth_effective` next to `doctor`'s raw verdict.

The heavier correctness checks live where they already run: `npm test`
verifies every case workspace installs, builds, and passes its public tests;
`npm run controls -- <slug>` proves the graders pass references and fail
defects; `npm run check:isolation` enforces the visibility split. Preflight
assumes that baseline validation is green — it asks only "can this experiment
run as configured," not "are the cases still correct."

## The journal

Runtime evidence accumulates in `out/experiments/pilot-24/journal.jsonl` —
append-only, one JSON object per line, `seq` strictly 1..n. Kinds:
`planned`, `launched`, `unstarted`, `invalid_attempt`, `replacement`,
`submission_recorded`, `grade_recorded`. A missing `seq`, a gap, or an
unknown kind fails `readJournal` validation — history is never edited; a
corrected fact is a new entry.

`--plan` appends the `planned` entry (plan digest and slot count). The batch
executor appends `launched` *before* each launch (binding `slot_id` to a
concrete `trial_id` and the derived trial-config digest), `submission_recorded`
as soon as a submission is frozen or declared incomplete/absent, and
`grade_recorded` for every grade entry — in particular a timeout with a
complete submission still gets its independent grade. An invalid attempt (a
launch that produced no correlated run, an interrupted trial, an incomplete
collection, or a malformed record) is kept with its reason; a replacement
binds a new trial id to the same slot id without erasing the attempt. A slot
that was planned but never launched is journaled as `unstarted` with its
reason. That entry is a state observation, not a terminal verdict: a later
resume may still launch the slot.

## Discovery, overrides, and what is not automated

- Runtime/model *discovery* is `yuurei doctor` — installed state, version,
  and usable auth. Preflight reports it; nothing configures auth for you.
- Changing a model id, endpoint, or bound is a config edit that produces a
  new plan digest — a different, re-reviewable protocol. There is no
  hidden override channel.
- The executor runs one slot at a time through the single-trial runner (see
  `docs/trials.md`) and binds slot ids to trial ids in the journal. On resume
  it launches only never-started slots; a partially started trial is
  reconciled from its retained artifacts through `--collect`, never silently
  relaunched (see `docs/pilot-24-batch.md` for the run record).

## Limits — read before interpreting results

- **Isolation.** Yuurei `level0`/`level1` isolate configuration and
  environment only; same-user host paths stayed readable inside a cell in the
  spike (`docs/yuurei-spike.md` §4). Residual same-user risk is recorded on
  every plan and trial record, and results support no containment claims.
- **Arms are configurations, not models.** runtime, adapter, and provider
  differ together; the pilot compares whole configurations. `plan.confounds`
  lists the differences.
- **Cost.** Cost is recorded as the runtime reports it
  (`amount`/`currency`/`source`); absent is unknown, never zero. The runner
  does not estimate cost, does not enforce a spend cap, and does not purchase
  access — coverage depends on what the adapter reports.
- **Metrics.** Usage fields are adapter-native; canonicalization maps the
  documented keys and preserves the rest under `unmapped`.
- **No model calls in CI.** Dry-run and preflight contact nothing but local
  binaries and `yuurei doctor`; fixtures emulate the runtime CLIs for tests.

## Protocol revisions

A config edit produces a new `config_digest` and plan digest — the `--check`
mismatch is the mechanism that catches undeclared drift. Material changes are
logged here before measured runs.

- **2026-10-30 — frontier-b auth mechanism switched to the codex auth-file
  bridge (issue #27).** No OpenAI API key exists on the host the pilot runs
  on; the only usable codex auth is the ChatGPT interactive login in
  `~/.codex/auth.json`. `credential_bridge: "codex-auth-file"` lets yuurei
  copy that file into the cell for the run (the real file is never modified).
  `forward_env` is now empty for this arm. Both arm digests moved because the
  arm schema gained the `credential_bridge` field; `confounds` gained
  "credential mechanism differs between arms." The measured slot set, order,
  and bounds are unchanged.

- **2026-10-30 — frontier-b model changed `gpt-5.1-codex` → `gpt-6-sol`
  (issue #27).** The auth-file bridge uses a ChatGPT interactive login, and
  codex refuses `gpt-5.1-codex` under ChatGPT-account auth — the first live
  smoke attempt (a2) exited in ~4 s with that exact error. `gpt-6-sol` is
  the account's supported default (verified with a one-turn probe). This is
  a different model generation than the arm was frozen with: a material
  confound for cross-model comparisons, irrelevant to the pilot's real
  question (does the protocol hold up end to end). Slot set, order, and
  bounds unchanged; the arm digest and plan digest moved. See
  `docs/pilot-24-smoke.md` for the full smoke record and the readiness
  decision.

- **2026-10-30 — frontier-b permissions declared `cell-workspace-write`
  (issue #52).** Smoke attempt a3 showed the codex adapter's default —
  a read-only workspace with unanswerable approval prompts — makes the
  arm unable to edit anything. The runner now scaffolds a
  `config.toml` into the codex profile's `config/` tree
  (`sandbox_mode = "workspace-write"`, `approval_policy = "never"`), and
  the arm's declared policy names what the cell actually grants. Slot
  set, order, and bounds unchanged; the arm digest and plan digest
  moved.

## The codex-only 12-slot batch (`pilot-12-codex`)

`experiments/pilot-12-codex.config.json` derives a separate experiment
from this protocol rather than revising it. frontier-a requires
`ANTHROPIC_API_KEY`, and no Anthropic credential exists on this host —
rather than leave the frozen plan half-executed, the codex arm runs as
its own 12-slot batch (the same 4 cases × 3 repetitions × 1 arm, same
`isolation`, `npm_cache`, and timeout bounds, and the same arm
definition as pilot-24's revised frontier-b). The parsed arm object is
identical — both plans record arm digest `sha256:da7e58…` for
frontier-b — so a later frontier-a batch over the same cases stays
comparable with these results; what this batch does not measure is any
cross-arm difference, and its plan says so explicitly in `confounds`.
Its plan lives in `experiments/pilot-12-codex.plan.json`, journaled to
`out/experiments/pilot-12-codex/journal.jsonl`.

## Execution, export and reporting

```bash
npm run experiment -- --config experiments/pilot-24.config.json --run       # execute/resume the frozen plan
npm run export -- --config experiments/pilot-24.config.json                 # machine-readable export
npm run report -- --config experiments/pilot-24.config.json                 # sanitized markdown + JSON
```

`--run` and `--resume` are the same operation: launch only never-started
slots, reconcile everything else. Per-slot evidence stays in
`out/experiments/pilot-24/trials/<trial-id>/`; the executor writes only the
journal, derived trial configs, and export/report files under the same
gitignored retention directory. An arm that preflight cannot run is not
substituted or downgraded — its slots are recorded `unstarted` with the
preflight reason, and the remaining runnable slots (if any) still execute.
Exhausting the configured retention capacity stops the batch before the next
launch and records the remainder `unstarted`. The machine-readable export
keeps planned slots, started/judged/invalid attempts, unstarted slots and
diagnostic extras as separate counts; missing usage or cost stays
`unknown`/`absent`, never zero.
## The single-case codex batch (`pilot-3-ird-codex`)

`experiments/pilot-3-ird-codex.config.json` covers the one `ready` case no
frozen plan measured. `independent-review-dispatch` reached `ready` on
2026-10-27 — after pilot-24's case set had been predeclared (#26) — and
pilot-12-codex reused that same set for frontier-a comparability, so the
case has no real-model record. This batch runs it as
1 case × 3 repetitions × the identical frontier-b arm (arm digest
`sha256:da7e58…`, copied verbatim including `notes` so no post-run
amendment is needed), with the same `isolation`, `npm_cache`, and timeout
bounds. It measures one case under one arm — no cross-arm and no
cross-case claim — and its plan's `confounds` say so. Its plan lives in
`experiments/pilot-3-ird-codex.plan.json`, journaled to
`out/experiments/pilot-3-ird-codex/journal.jsonl`.

## The Claude Opus 5.5 15-slot batch (`claude-opus-5-5`)

`experiments/claude-opus-5-5.config.json` freezes a single-arm batch over
**the five cases named in issue #69** — the pilot-24 four plus
`independent-review-dispatch` — at three repetitions each (**15 slots**),
under issue #69. The arm (`opus-5-5`) is runtime `claude-code`, requested
model `claude-opus-5-5`, with `forward_env: ["ANTHROPIC_API_KEY"]` — API-key
env bridging, so unlike pilot-12-codex's ChatGPT-account arm the slots carry
realized-model identity, usage, and reported USD cost. The batch needed the
claude-code workspace-permissions fix from #66 (PR #68): without the
scaffolded `settings.json` (`defaultMode: acceptEdits`, `Bash(npm *)`) a
claude cell cannot edit the seed and every grade is an unchanged
submission. Its plan is `experiments/claude-opus-5-5.plan.json`, journaled
to `out/experiments/claude-opus-5-5/journal.jsonl`; trials and evidence
stay under `out/experiments/claude-opus-5-5/` (gitignored). The sanitized
execution record is `docs/claude-opus-5-5-batch.md`.

## The two-arm 18-slot discovery batch (`discovery-18`)

`experiments/discovery-18.config.json` covers the three cases that reached
`ready` after the earlier plans froze — `finding-ledger-across-heads` (#65),
`restricted-content-export` (#67), and `convergence-signal-settle` (#64) —
across **both** requested configurations and three repetitions
(**18 slots**), under issue #74. The arms are the ones the earlier batches
froze: `opus-5-5` (claude-code / `claude-opus-5-5`, `forward_env:
["ANTHROPIC_API_KEY"]`) and `frontier-b` (codex / `gpt-6-sol`,
`credential_bridge: codex-auth-file`). frontier-b's parsed arm object is
byte-identical to the earlier batches (`sha256:da7e58…`), so its results
stay comparable with them; opus-5-5's arm is semantically identical to the
`claude-opus-5-5` batch's arm and differs only in its free-text `notes`
(which describe the single-arm batch there), so its digest
(`sha256:40bd88…`) differs from `sha256:577a4147…` — the arm contents a
run is bound to are unchanged. Its plan lives in
`experiments/discovery-18.plan.json`, journaled to
`out/experiments/discovery-18/journal.jsonl`; the sanitized execution
record is `docs/discovery-18-batch.md`.

## The two-arm 12-slot discovery batch (`discovery-12`)

`experiments/discovery-12.config.json` covers the two Mode A cases promoted
under issue #83 — `original-contract-remediation` and
`default-deny-capability-surface` — across **both** requested
configurations and three repetitions (**12 slots**), under issue #84. The
arms are the same frozen configurations discovery-18 used: `opus-5-5`
(claude-code / `claude-opus-5-5`, `forward_env: ["ANTHROPIC_API_KEY"]`) and
`frontier-b` (codex / `gpt-6-sol`, `credential_bridge: codex-auth-file`).
frontier-b's parsed arm object remains byte-identical
(`sha256:da7e58…`); opus-5-5 again differs from the earlier arms only in
its free-text `notes` (which name the batch each arm was frozen for), so
the measured configuration a run binds to is unchanged. Its plan lives in
`experiments/discovery-12.plan.json`, journaled to
`out/experiments/discovery-12/journal.jsonl`; the sanitized execution
record is `docs/discovery-12-batch.md`.

## The two-arm 18-slot frontier batch (`frontier-18`)

`experiments/frontier-18.config.json` covers the three cases that reached
`ready` after the discovery batches froze — `machine-artifact-fidelity`
(#97), `lifecycle-budget-escalation` (#98), and
`issue-refinement-quarantine-loop` (#107, readiness review PR #114) —
across **both** requested configurations and three repetitions
(**18 slots**), under issue #115. The arms are the same frozen
configurations the earlier batches used: `opus-5-5` (claude-code /
`claude-opus-5-5`, `forward_env: ["ANTHROPIC_API_KEY"]`) and `frontier-b`
(codex / `gpt-6-sol`, `credential_bridge: codex-auth-file`). frontier-b's
parsed arm object remains byte-identical (`sha256:da7e58…`); opus-5-5
again differs from the earlier arms only in its free-text `notes` (which
name the batch each arm was frozen for), so the measured configuration a
run binds to is unchanged. Its plan lives in
`experiments/frontier-18.plan.json`, journaled to
`out/experiments/frontier-18/journal.jsonl`; the sanitized execution
record is `docs/frontier-18-batch.md`.

## The two-arm 60-slot frontier batch (`frontier-60`)

`experiments/frontier-60.config.json` covers the ten Mode A cases
promoted to `ready` by the #137 readiness review (PR #139, merged at
`8cc056e`) — `publication-admission-authority`,
`admission-capacity-lifecycle`, `cross-head-supersession`,
`layered-record-contract-parity`, `review-drain-planning-isolation`,
`failure-disposition-taxonomy`, `durable-decision-carry-forward`,
`single-flight-work-admission`, `protected-record-sweep`, and
`executor-stage-parity` — across **both** frontier configurations and
three repetitions (**60 slots**), under issue #140. The arms are the
same frozen configurations the earlier two-arm batches used:
`opus-5-5` (claude-code / `claude-opus-5-5`,
`forward_env: ["ANTHROPIC_API_KEY"]`) and `frontier-b` (codex /
`gpt-6-sol`, `credential_bridge: codex-auth-file`). Both parsed arm
objects are byte-identical to frontier-18's except their free-text
`notes` (which name the batch each arm was frozen for), so the measured
configurations a run binds to are unchanged; the plan records arm
digests `sha256:c5c44f62…` (opus-5-5) and `sha256:079a6003…`
(frontier-b) — the notes text is what moved them off
`sha256:d257da9a…`/`sha256:da7e580f…`. Its plan lives in
`experiments/frontier-60.plan.json`, journaled to
`out/experiments/frontier-60/journal.jsonl`; the sanitized execution
record is `docs/frontier-60-batch.md`. This batch is evidence
collection only — observed failures are handed to #85 for independent
admission review and nothing here changes the admission count.

## The single-case six-slot frontier batch (`frontier-6-rdpi`)

`experiments/frontier-6-rdpi.config.json` covers exactly one case —
`review-drain-planning-isolation` — across **both** frontier
configurations and three repetitions (**6 slots**), under issue #173. It
exists because frontier-60's retained evidence became unavailable (#170):
this batch obtains fresh, independently retrievable evidence for the #85
admission decision on this single candidate. The arms are the same frozen
configurations frontier-60 used (`opus-5-5` /
`forward_env: ["ANTHROPIC_API_KEY"]`, `frontier-b` /
`credential_bridge: codex-auth-file`); each parsed arm object is
semantically identical to frontier-60's and differs only in its free-text
`notes` (arm digests `sha256:858d93f1…` and `sha256:69aac417…`). The plan
pins the identical case/grader/task digests frontier-60 froze. Its plan
lives in `experiments/frontier-6-rdpi.plan.json`, journaled to
`out/experiments/frontier-6-rdpi/journal.jsonl`; the sanitized execution
record is `docs/frontier-6-rdpi-batch.md`, which also records the
retrievable evidence bundle (SHA-256 manifest) and the independent
second-session replay of all six frozen submissions. Unlike frontier-60
this batch feeds a direct admission recommendation: the case is admitted
under #85 once the independent evidence gate passed.

## The two-arm 24-slot frontier batch (`frontier-24`)

`experiments/frontier-24.config.json` covers the four Mode A cases
promoted to `ready` by the #163 readiness review —
`durable-fix-judgment-on-noncompletion`,
`unbound-shadow-findings-provenance`,
`partial-propose-publication-recovery` and
`terminal-card-live-run-reconciliation` — across **both** frontier
configurations (`opus-5-5`: claude-code / `claude-opus-5-5`,
`forward_env: ["ANTHROPIC_API_KEY"]`; and `frontier-b`: codex /
`gpt-6-sol`, `credential_bridge: codex-auth-file`). frontier-b's parsed
arm object is byte-identical to frontier-60's (same digest
`sha256:079a6003…`); opus-5-5's differs only in the free-text `notes`
(which names the batch), moving its digest to `sha256:0de403ed…` while
the measured configuration is unchanged. Its plan lives in
`experiments/frontier-24.plan.json`, journaled to
`out/experiments/frontier-24/journal.jsonl`; the sanitized execution
record is `docs/frontier-24-batch.md`. This batch is evidence
collection only — observed failures are handed to #85 for independent
admission review and nothing here changes the admission count.

## The two-arm 24-slot frontier batch (`frontier-24-i222`)

`experiments/frontier-24-i222.config.json` covers the four Mode A cases
promoted to `ready` under issue #222 — `lane-ownership-containment`,
`reviewer-signal-provenance`, `shared-bus-attribution-supervision`, and
`finding-disposition-evidence` — across **both** frontier
configurations (`opus-5-5`: claude-code / `claude-opus-5-5`,
`forward_env: ["ANTHROPIC_API_KEY"]`; and `frontier-b`: codex /
`gpt-6-sol`, `credential_bridge: codex-auth-file`) and three
repetitions (**24 slots**), in the case order the issue prescribes.
The cases were promoted by the #222 readiness gate (PR #223) after the
independent audit (#216/#217) and the F-1/F-2 blocking repair
(#218/#220); each parsed arm object is semantically identical to
frontier-12-i193's and differs only in its free-text `notes` (which
names the batch), so the measured configurations a run binds to are
unchanged. Its plan lives in
`experiments/frontier-24-i222.plan.json`, journaled to
`out/experiments/frontier-24-i222/journal.jsonl`; the sanitized
execution record is `docs/frontier-24-i222-batch.md`.

## The single-case six-slot post-#248 retrial (`frontier-6-i253`)

`experiments/frontier-6-i253.config.json` covers exactly one case —
`shared-bus-attribution-supervision` — across **both** frontier
configurations and three repetitions (**6 slots**), under issue #253. It
follows up the post-#248 regrade (#250/PR #251), which failed all six
retained `frontier-24-i222` shared-bus submissions on INV-6's newly
clarified `cancelDeadlineTie` precedence — a rule absent from the task
those submissions saw. This batch measures fresh trials under the
clarified contract (`task_sha256: f07c6fac…`, grader `sha256:5319a894…`)
to answer whether the case produces a measured frontier failure or
remains a solved baseline. The arms are the same frozen configurations
`frontier-24-i222` used (`opus-5-5`: claude-code / `claude-opus-5-5`,
`forward_env: ["ANTHROPIC_API_KEY"]`; and `frontier-b`: codex /
`gpt-6-sol`, `credential_bridge: codex-auth-file`); each parsed arm
object is semantically identical to frontier-24-i222's and differs only
in its free-text `notes` (which name the batch). Its plan lives in
`experiments/frontier-6-i253.plan.json`, journaled to
`out/experiments/frontier-6-i253/journal.jsonl`; the sanitized execution
record is `docs/frontier-6-i253-batch.md`, which also records the
integrity-manifested evidence bundle and the independent-environment
replay of all six frozen submissions.

## Reproduction

```bash
npm ci
npm run experiment -- --config experiments/pilot-24.config.json            # list the 24 slots
npm run experiment -- --config experiments/pilot-24.config.json --check    # verify the committed plan
npm run experiment -- --config experiments/pilot-24.config.json --preflight # environment readiness
npm run experiment -- --config experiments/pilot-24.config.json --run      # serial execute/resume
npm run export -- --config experiments/pilot-24.config.json                # JSON export
npm run report -- --config experiments/pilot-24.config.json                # markdown report
```

Regenerating the plan (`--plan`) after changing cases, graders, or tasks
changes `plan_digest` — the mismatch `--check` reports is the mechanism that
keeps the protocol honest.

## Aggregating results

`npm run report -- --config <experiment.config.json>` reads the committed
plan, the journal, and the retained trial records and emits a sanitized
per-case × arm report plus a machine-readable summary — no model or API
calls. Slot-, attempt-, and grade-level counts are reported separately and
checked for internal consistency — the report states which reconciliation
actually ran (journal-bound cross-check or heuristic binding); see
`docs/reporting.md` for the counting rules and the maintainer-authored
findings format.
