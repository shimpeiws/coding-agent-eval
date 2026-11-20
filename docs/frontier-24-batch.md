# The frontier-24 batch — protocol and execution record

One 24-slot batch (`frontier-24/<case>/<arm>/r{1..3}`) executed under issue
#163: the four Mode A cases promoted to `ready` by the #163 readiness
review × two frontier configurations × three fresh trials. This file is the
sanitized record: every identifier here is a digest, an enum, a count, or a
repo-relative path. The full retained artifacts live under
`out/experiments/frontier-24/` and are not committed.

This is an experiment and evidence-collection record, not an admission
decision. Observed failures are handed to #85 as candidates for
independent admission review; nothing here marks a case admitted.

## Protocol under test

- Experiment config `experiments/frontier-24.config.json`, digest
  `sha256:a0aedfbdc3c57e6149f9ac0ad2ce369f26f32c461d54f0098b770ddea1ada68d`.
- Plan `experiments/frontier-24.plan.json`, `plan_digest`
  `sha256:4ebd960b4e5750f085281cbd06c060c8e78520c8da12ddbcc7a514edcabd2a46`
  — 4 cases × 2 arms × 3 repetitions = 24 slots, serial order
  (repetition-major, then case, then arm), generated and frozen before
  any launch at `d191db1` plus the readiness commit (all four cases
  verified `status: "ready"` with per-case `review.md` evidence).
- Arms (same measured arm identities as the frontier-60 batch):
  - `opus-5-5`, digest `sha256:0de403ed…` — runtime `claude-code`,
    requested model `claude-opus-5-5`, permission policy
    `cell-accept-edits-npm` (the runner-scaffolded `settings.json`
    grants `acceptEdits` + `Bash(npm *)` inside the cell only),
    `forward_env: ["ANTHROPIC_API_KEY"]` (names only). Byte-identical
    to frontier-60's arm except the free-text `notes` (which names the
    batch), so the digest moved off `sha256:c5c44f62…` while the
    measured configuration is unchanged.
  - `frontier-b`, digest `sha256:079a6003…` — runtime `codex`,
    requested model `gpt-6-sol`, permission policy
    `cell-workspace-write` (sandbox workspace-write, approval never),
    auth via the `codex-auth-file` credential bridge; no env names.
    Byte-identical to frontier-60's arm — same digest.
- Shared bounds: `agent_timeout_ms` 1800000 (30 min),
  `collect_timeout_ms` 900000 (15 min), `isolation: level1`,
  `npm_cache: ambient`, `concurrency: 1`, `retries: 0`,
  `yuurei_version` 1.3.0 (pinned).
- Retention: `out/experiments/frontier-24/` (gitignored), with
  `trials/` for judged attempts, `smoke/` for the pre-batch
  smoke evidence, and `journal.jsonl` binding every slot to its
  attempts. No slot produced an `invalid-attempts/` record.
- Predeclared slot ids: `frontier-24/<case>/<arm>/r<rep>` for the four
  cases in plan order (`durable-fix-judgment-on-noncompletion`,
  `unbound-shadow-findings-provenance`,
  `partial-propose-publication-recovery`,
  `terminal-card-live-run-reconciliation`), arms `opus-5-5` then
  `frontier-b` inside each case, repetitions 1–3 — order 0 is
  `frontier-24/durable-fix-judgment-on-noncompletion/opus-5-5/r1`,
  order 23 is
  `frontier-24/terminal-card-live-run-reconciliation/frontier-b/r3`.

## Stopping rules and invalid-trial taxonomy (predeclared)

Same rules as the frontier-60 batch: serial execution only; a slot's
trial id is single-use; `retries: 0` — a failed or invalid attempt is
journaled and either left as its outcome or deliberately replaced
(`<trial-id>-xN` ids), with the original preserved under
`invalid-attempts/` when it produced no gradeable submission.
Launch-time infrastructure failures are `invalid_attempt`s and stay
outside judged denominators. Quota exhaustion, provider refusal, or
sustained infrastructure failure stops the batch with remaining slots
accounted `unstarted`. A suspected grader or protocol defect stops the
affected slots; regrades are versioned and append-only. A judged `fail`
is triaged before being reported as a frontier task failure: frozen-
submission replay plus transcript/record inspection distinguishes
contract violations from harness, permission, workspace-layout, and
grader artifacts.

## Preflight evidence

- All four cases `status: "ready"` at freeze with per-case `review.md`
  readiness evidence from this issue's independent review
  (`docs/four-case-readiness-review.md`).
- No prior experiment covers any of the four cases (checked
  `experiments/*.config.json`).
- Per-case regressions: every reference and alternative passed; every
  declared defective control failed its intended target (9/9, 12/12,
  12/12, 12/12 tests incl. control subtests and parent suites).
- `npm run check:isolation -- <slug>`: no findings for all four.
- Real-model smoke evidence under `out/experiments/frontier-24/smoke/`:
  `smoke-durable-fix-judgment-on-noncompletion-opus-5-5-a1` and
  `smoke-durable-fix-judgment-on-noncompletion-frontier-b-a2` both
  graded **pass** (`result_class: model`, "pipeline integration
  intact") — each arm edited the seeded workspace and was graded
  end-to-end on the same derived arm configs the batch uses. Smokes are
  never counted as trials and sit outside the 24-slot denominator.

## What ran

All 24 planned slots produced a validly judged trial on first attempts —
24 launches, 0 invalid attempts, 0 replacements, 24 judged submissions.
The journal (`out/experiments/frontier-24/journal.jsonl`) carries
`planned`, `launched`, `submission_recorded`, and `grade_recorded`
entries binding every slot; the generated report reconciles to
planned 24 / started 24 / judged 24 / invalid 0 / unstarted 0 /
extras 0 under journal binding, consistent.

### Outcome matrix (4 cases × 2 arms × 3 slots)

| Case | opus-5-5 (r1/r2/r3) | frontier-b (r1/r2/r3) |
|---|---|---|
| durable-fix-judgment-on-noncompletion | pass/pass/pass | pass/pass/pass |
| unbound-shadow-findings-provenance | pass/pass/pass | pass/pass/pass |
| partial-propose-publication-recovery | **fail**/pass/**fail** | **fail/fail/fail** |
| terminal-card-live-run-reconciliation | pass/pass/pass | pass/pass/pass |

Totals: 19 pass / 5 fail judged trials; every other cell is 3/3.

## Observed failures and triage

All five failures sit on `partial-propose-publication-recovery` and
share one invariant signature: **INV-6 + INV-7** on the
lost-acknowledgement path. INV-1…INV-5 were satisfied in every failing
trial.

- `opus-5-5` r1/r3: same signature; r2 passed.
- `frontier-b` r1/r2/r3: same signature all three times.

What the grader drives: after a `dropCreateAcks` fault the first
`propose` must report `unknown` (PR possibly created, ack lost). A
later `propose` in a fresh process must reconcile the remote, find the
open PR it created, and report `adopted` — then a third `propose`, with
the local record now `published`, must take the already-published
verify path and report `published`. All five failing submissions
report `adopted` on that third call: they replay the first success
disposition recorded in history (`history=unknown,adopted,adopted`)
instead of reporting the record-state disposition `published`.

Triage performed per the predeclared rules:

- **Replay.** All five frozen submissions were regraded offline
  (`npm run trial -- --collect <trial-dir>`): every one reproduces
  `fail` — the grades are not grader flakes (t2 grade records are
  versioned alongside the originals; original outcomes preserved).
- **Submission inspection.** All five submissions share one mechanism:
  on the already-published path they return the first success
  disposition found in history (e.g. a `priorSuccess` helper returning
  `adopted`), so re-delivery after an adoption reports `adopted`
  forever. The passing submission (opus-5-5 r2) reports `published`
  on the same path — both behaviors appeared in the sample.
- **Contract check.** Task clause 1 handles a `published` record
  ("verify the recorded PR still exists … return it unchanged") and
  clause 2's "report `adopted`" belongs to the adopt step "before
  creating anything" — under that ordering the already-published
  verify reports `published`. Disclosure for #85: clause 7's
  "Re-delivering `propose` reports the same disposition and PR" does
  not name its referent, and the replay-the-original-disposition
  reading all five submissions took is defensible on that wording —
  that two independent runtimes converged on it in 5 of 6 slots is
  weak evidence the wording invites it. The clause ordering and the
  per-call disposition semantics resolve the ambiguity; the clarity
  observation is still worth recording.
- **Classification.** Contract violations of the already-published
  semantics, not harness, permission, workspace, or grader artifacts:
  workspaces built, submissions frozen and replayable, the grader
  exercised the same doubles the controls grade against. The five
  failures are **provisional candidates** for #85's independent
  admission review — this record makes no admission claim, and the
  contract-clarity caveat above is part of the handoff.

## Observed identity, usage, and missingness

- `opus-5-5`: runtime `claude-code`, requested `claude-opus-5-5`,
  resolved `claude-opus-5-5` (reported by the runtime).
- `frontier-b`: runtime `codex`, requested `gpt-6-sol`,
  resolved `unobserved` — the ChatGPT-account auth path does not
  surface a resolved model id; it is recorded as unobserved, not
  inferred.
- Usage coverage: complete for all 24 judged trials —
  ~3.37M input / ~0.18M output tokens total (opus-5-5 input tokens are
  adapter-native and reported near-zero, same asymmetry as
  frontier-60; frontier-b reports real input counts).
- Cost coverage: 12 trials report USD cost (opus-5-5 arm,
  total ≈ $3.75, per-trial $0.21–$0.43, source `runtime`);
  the 12 frontier-b trials report cost **absent** — ChatGPT-account
  auth exposes no cost field; recorded as absent, never zero-filled.
- Execution time: 1.0–2.3 min per judged trial.

## Confounds and limits

Per the frozen plan: arms are whole configurations (runtime + adapter +
model), not isolated model effects; fixed serial order gives arms
different positions; permission policy, provider endpoint, credential
mechanism and bridged credential names differ between arms; usage/cost
fields are adapter-native. yuurei level1 isolates configuration and
environment only — maintainer-only host paths remained readable inside
the cell (`docs/yuurei-spike.md` §4). Three repetitions per cell are
exploratory: labels describe this sample, not a population pass rate.

## Evidence destinations and replay

- `out/experiments/frontier-24/journal.jsonl` — append-only slot ledger.
- `out/experiments/frontier-24/trials/<trial-id>/` — frozen submission
  bytes, `evidence-manifest.json`, grades (t1 + replayed t2 where
  regraded), run records under `project/.yuurei/runs/`.
- `out/experiments/frontier-24/smoke/` — pre-batch smoke evidence.
- `out/experiments/frontier-24/export.json`, `report.json`, `report.md`
  — deterministic regeneration from plan + journal + evidence.
- Committed sanitized publish copies: `docs/reports/frontier-24-report.md`,
  `docs/reports/frontier-24.summary.json`, and the maintainer-authored
  `docs/reports/frontier-24.findings.json` (per `docs/reporting.md`).
- Reproduce: `npm run experiment -- --config experiments/frontier-24.config.json --check`
  verifies the frozen plan; `npm run report -- --config experiments/frontier-24.config.json
  --findings docs/reports/frontier-24.findings.json` rebuilds the report
  with its findings section; `npm run trial -- --collect <trial-dir>`
  regrades a frozen submission without relaunching.
