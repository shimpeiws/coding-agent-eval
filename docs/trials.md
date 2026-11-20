# Durable single-trial runner

`npm run trial` executes one trial of a case against a Yuurei-managed coding
agent runtime, recovers the exact submitted workspace, and grades it through
the same `gradeWorkspace` path the case tooling uses. It exists so a trial is
a durable, restartable artifact: every fact it asserts is either written to an
immutable record before launch or observed and recorded afterwards — nothing
is inferred, nothing is silently substituted.

The runner uses only Yuurei's public CLI (`yuurei run`) and its durable
run-directory record (`trace.json`, `baseline-manifest.json`, `changes.json`,
the retained workspace bytes). It does not import Yuurei internals.

## Commands

```bash
# Dry-run preflight (default): validates the config, case, trial id, yuurei
# pin, and npm cache route. Writes nothing, launches nothing.
npm run trial -- --config <file> --case <slug> --trial <id>

# Execute one trial end to end: prepare -> seed -> launch -> collect ->
# reconstruct -> grade -> attest.
npm run trial -- --config <file> --case <slug> --trial <id> --execute

# Post-launch recovery on an existing trial directory: reconstructs and/or
# regrades from the recorded run. NEVER relaunches the agent. Appends grades
# to the ledger, so a regrade under a changed grader is a distinct report.
npm run trial -- --collect <trial-dir>
```

`--out <dir>` overrides the trials root (default `out/trials/`, gitignored).

Exit codes: `0` completed/valid, `2` usage/config error, `3` record/launch/
collection error, `4` interrupted (SIGINT/SIGTERM or controller abort).

## Trial configuration

A trial config is a maintainer-side JSON document; its exact bytes are
digested into `request.json` so a trial is attributable to the precise
configuration that launched it. Validation fails closed: unknown fields and
mistyped keys are errors.

```json
{
  "schema_version": 1,
  "runtime": "claude-code",
  "profile": "trial-claude-code",
  "model": "claude-sonnet-4-5-20250929",
  "isolation": "level1",
  "agent_timeout_ms": 1800000,
  "collect_timeout_ms": 900000,
  "forward_env": ["ANTHROPIC_API_KEY"],
  "npm_cache": "ambient"
}
```

| Field | Meaning |
| --- | --- |
| `runtime` | Yuurei adapter: `claude-code`, `codex`, or `opencode`. |
| `profile` | Yuurei profile name scaffolded for the trial (default `trial-<runtime>`). |
| `model` | Requested model id written into the run definition; `null` means the runtime's default. The *realized* model is observed from the trace and recorded separately — a fallback is never relabeled. |
| `isolation` | `level0` or `level1` (default `level1`). |
| `agent_timeout_ms` | Per-run agent timeout handed to yuurei's `timeout` field; `null` means none. |
| `collect_timeout_ms` | Deadline on the controller's post-exit *grade* work (default 900 s): it is checked immediately before grading — an expired deadline skips grading with a failed phase — and the remaining budget is handed to the grader subprocess (and its installs) as their timeout. Submission reconstruction runs before that check and is not itself bounded by this deadline (each baseline `git show` gets its own 30 s timeout). |
| `forward_env` | Environment variable **names** bridged into the `yuurei` invocation — the mechanism by which an adapter's credential bridge sees a key. Bare identifiers only: `KEY=value` is rejected, so a config cannot smuggle a secret into the record. Values are never read, logged, or written. |
| `credential_bridge` | `null` (default) or a yuurei auth-file bridge — `codex-auth-file` for `codex`, `opencode-auth-file` for `opencode`. The bridge copies the runtime's interactive-login file into the cell for the run and scrubs the copy on exit; the real file is never modified. Bound to its owning runtime: a bridge under the wrong runtime is a config error. |
| `npm_cache` | `"ambient"` uses the machine's npm default cache (warmed by `npm ci`), or a path to a prepared offline cache. The path is seeded into the cell as `.npmrc` (`offline=true`, `ignore-scripts=true`) — dependency bootstrap inside the cell is offline and unrelated to model connectivity. |
| `fixture` | `{ "directives": {...} }` selects the deterministic stub runtime (`runner/fixtures/`) instead of a real runtime — for `claude-code`/`codex` only. Used by the test suite; never for a real measurement. |

## What a trial writes

Every trial lives under `out/trials/<trial-id>/` (gitignored; see
`docs/confidentiality.md`):

```text
<trial-id>/
├── request.json           IMMUTABLE — written before launch, never rewritten
├── trial.json             mutable live record (phases, realized, grades, errors)
├── evidence-manifest.json sha256 + bytes of every retained file in the dir
├── prepared/              host-side prepared workspace (install verified)
├── seed/                  standalone git repo handed to --seed-repo
├── project/               the trial-owned yuurei project (.yuurei/)
├── fixture/               copied stub runtime, when the fixture is in use
├── submission/            the frozen reconstructed submission
└── grades/                preserved grader reports (one file per grading)
```

### `request.json` — the requested record

Written before `yuurei` is invoked; the only copy of intent. Records the trial
id, case slug plus eval HEAD/dirty state, case and grader tree digests, task
SHA-256 and byte count, the clean seed commit and file digest, the config
digest, the requested model/runtime/profile, resolved versions (node, npm,
yuurei, runtime CLI), the execution limits, and the exact task-delivery bytes
hash (`task_delivery.wrapper: "verbatim"` — the task file is the case's
`task.md` byte-for-byte).

### `trial.json` — the realized record

Everything observed *after* launch lands here, keyed off the correlated
`yuurei_run_id`: the realized model (requested vs resolved, with
`model.fallback: true` when they differ), runtime id/version, profile digest,
execution exit code/signal/duration/`timed_out`, the yuurei wrapper's own
exit code (`cli_exit` — never the runtime verdict on its own), canonical
usage, the cost record, diagnostics, transcript truncation paths, and whether
`result.txt` was recorded.

`usage` maps adapter-native fields onto canonical keys and **drops** the
deprecated aliases (`cache_creation_input_tokens`, `cached_input_tokens`) that
repeat a canonical quantity — a consumer summing keys would double-count the
cache traffic. Unmapped keys are preserved under `unmapped`. `cost` records
`amount`/`currency`/`source` as the runtime reported them; an absent cost is
`kind: "absent"` with `amount: null` — unknown cost is never recorded as zero,
and this runner never synthesizes estimates.

### Phases

`phases` is a per-phase state (`pending | running | done | failed | skipped |
interrupted`) with `started_at`/`elapsed_ms`/`detail`:

- **preparation** — case prepare (offline install, isolation scan), seed
  build and re-scan, project scaffold, `request.json` write.
- **execution** — the `yuurei run` invocation and run-id correlation.
- **submission** — exact reconstruction into `submission/` (`frozen`,
  `incomplete`, or `absent` on the record).
- **grading** — `gradeWorkspace` on the frozen tree; `skipped` when the
  collection was incomplete (incomplete collection yields no fair judgment).
- **finalization** — the evidence manifest.

The states are orthogonal: a timed-out or errored *execution* still reaches
submission and grading when the durable record is complete.

### Exact submission recovery

The submission is reconstructed from `changes.json` (the authoritative delta)
plus the retained workspace bytes and the verified baseline — never from
`patch.diff` alone, and never by trusting the changed-files directory as a
complete submission. `baseline-manifest.json` digests are verified file by
file from the seed repository at the recorded HEAD. Missing, malformed, or
mutually inconsistent manifests (baseline mismatch, delete+change of one
path, retained bytes `changes.json` does not record) all make the collection
`incomplete` — which is graded as nothing, not as a no-change submission.

An *explicit* no-change run — `changes.json` present with empty
added/modified/deleted — is a complete record and grades normally.

### Interruption and restarts

SIGINT/SIGTERM (or a controller abort) kills the owned process **group** —
the whole yuurei tree, not just the wrapper — then marks the in-flight phase
`interrupted`, the pending ones `skipped`, appends an `interrupted` error
entry, and flushes the record. Whatever the run produced is preserved.

A restarted controller runs only `--collect` on the same trial directory. It
correlates solely by the recorded run id — or, when the first controller died
before correlation, adopts the run dir only when it is the *only* one inside
the trial-owned project (zero or several are explicit errors, never a "latest"
guess). Collect never invokes the runtime again.

A trial id is single-use: `runTrial` refuses to launch into an existing trial
directory. Re-running the same trial id is how the pilot journal distinguishes
"planned" from "actually executed."

## Smoke trials

The integration smoke (`issue #27`, `npm run smoke`) is bookkeeping around
this runner, not a second executor:

```bash
# Resolve the next attempt id and write the arm's derived trial config.
npm run smoke -- --config experiments/pilot-24.config.json --arm frontier-b --case completed-run-adoption

# Sanitized record: versions, digests, cli_exit vs execution, replay
# comparison, and the environment/capture/grader/model classification.
npm run smoke -- --report <trial-dir> --config experiments/pilot-24.config.json
```

Smoke trial ids are `smoke-<case>-<arm>-a<n>`, allocated by scanning the
smoke trials root (`<retention.dir>/smoke`). The trial config is *derived*
from the frozen arm — runtime, model, isolation, timeouts, npm cache,
`forward_env`, and `credential_bridge` map one-to-one — so a smoke cell
cannot drift from the protocol. The attempt budget is three *attempts*
total (the original plus the issue's two diagnostic retries); the allocator
refuses a fourth. An attempt is spent at plan time — both the trial
directory and the plan-time `.attribution.json` sidecar count, so a plan
that was never executed still consumes a slot. Smoke trials never carry a
`fixture` block.

## Error taxonomy

`trial.json.errors[]` and the CLI report `TrialError` kinds:

| kind | meaning |
| --- | --- |
| `usage_error` | bad trial id, or a second launch into an existing trial dir |
| `config_error` | config missing/invalid, ambient npm cache unresolvable |
| `preparation_error` | workspace install/isolation/seed/yuurei-pin failure |
| `launch_error` | `yuurei` could not be started at all |
| `record_error` | run record missing/malformed/ambiguous/mismatched — never inferred |
| `collection_incomplete` | durable record incomplete (reserved; today surfaces as `submission.status: "incomplete"`) |
| `interrupted` | controller abort or signal |

## Trust limits — read before interpreting results

- Yuurei `level0`/`level1` isolate **configuration and environment**, not the
  same-user filesystem: maintainer-only host paths remained readable from
  inside a cell in the spike (see `docs/yuurei-spike.md` §4). Every trial
  record carries this as `isolation_residual_visibility`. Results do not
  support claims about hostile-agent containment.
- The credential bridge is adapter-gated by name (e.g. `claude-code` bridges
  `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` only). `forward_env` names land
  in yuurei's environment; whether they reach the cell is the adapter's
  contract.
- For `codex` trials the scaffolded profile `config/` carries a
  `config.toml` granting `sandbox_mode = "workspace-write"` and
  `approval_policy = "never"` (#52): `codex exec` defaults to a read-only
  workspace, which would make every trial grade an unchanged submission.
  This is write access inside the cell only — it does not widen the
  filesystem-isolation boundary described above.
- `cli_exit` is the wrapper's status, not the runtime's; `execution.*` is the
  runtime's. The two disagree legitimately (a timed-out run can still exit
  its wrapper non-zero).
- The smoke report's path masking is best-effort deny-listing, not a
  guarantee: exotic host paths (whitespace-bearing mount points, spaced
  `file://` URLs) can leave fragments behind. Read a report before
  committing or pasting it. #49 replaces masking with an allow-list record
  that carries no free text at all.
- A `frozen` submission is byte-exact against the durable record — it is not
  a claim that the agent's *intent* was captured, only its visible tree.
- The fixtures prove the plumbing deterministically; they say nothing about
  model behavior.

## Retention and cleanup

Trial directories are retained under `out/trials/` until deleted by hand.
`evidence-manifest.json` attests the retained bytes of everything else in the
dir (`trial.json` and the manifest itself are listed as `mutable_files`, not
digested — the manifest is written before the record's final flush). To drop
a trial, remove its directory; nothing else references it.
