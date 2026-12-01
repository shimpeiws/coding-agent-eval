# Distribution inventory — v0.1.0

What this repository ships, what was omitted or sanitized during release
preparation, and the checks actually executed for this distribution. For the
underlying policy see `docs/confidentiality.md`; for the release plan see
`docs/release-scope.md`.

## Included

- **`cases/` — all 42 diagnostic cases**, matching `docs/case-inventory.json`.
  Each case ships its agent-visible `workspace/`, `task.md`, `grader/`,
  `controls/` (reference, defective, and declared single-defect controls),
  `case.json`, `provenance.md`, `review.md`, `README.md`, and per-case
  `requirements.md`/`validation.md` where authored. Frozen workspace, grader,
  and control code is byte-identical to the recorded source.
- **`scripts/` — the full TypeScript lifecycle toolchain**: prepare, grade,
  controls, reset, public-tests, check-isolation, check-workspaces,
  check-submission, check-reproducible, ci-classify, ci-gate, seed-cache,
  case-actions, mode-b harness, staging/packaging for `submission/`, and
  `scripts/lib/` shared modules with their unit tests.
- **`runner/` — the Yuurei trial runner** (`runner/lib/`,
  `runner/fixtures/`) including the Anthropic/Codex credential-bridge
  conventions documented in `AGENTS.md`.
- **`experiments/` — 15 frozen experiment protocols** (`*.config.json` +
  `*.plan.json`), retained as historical protocol records.
- **`docs/` — methodology and evidence**: `methodology.md`, `case-design.md`,
  `confidentiality.md`, `result-schema.md`, `trials.md`, `experiments.md`,
  `reporting.md`, `validation.md`, `ci-change-classes.md`, `yuurei-spike.md`,
  batch/readiness records, `docs/reports/` (corpus-13 and frontier measured
  studies), `docs/reviews/` (human review/approval records), and
  `docs/submission/` (evidence-sharing policy and packaging procedure).
- **`submission/` — the staged shareable package**: `manifest.json`,
  `README.md`, `REPRODUCTION.md`, `LICENSE`, `.env.example`, `tools/`, and five staged
  tasks (`bound-verification-profile`, `durable-review-state`,
  `planner-mcp-allowlist-enforcement`, `review-drain-planning-isolation`,
  `workflow-path-authority-conflict`) with pinned digests and evidence
  `SHA256SUMS`.
- **`templates/case/`** — the copyable case skeleton.
- **Root files**: `package.json`/`package-lock.json`, `tsconfig.json`,
  `.node-version` (Node 24), `LICENSE` (MIT), `README.md`, `AGENTS.md`,
  `.gitignore`, `.gitleaks.toml`, `.gitleaksignore`,
  `.github/workflows/ci.yml`, `.github/workflows/secret-scan.yml`,
  `docs/release-scope.md`, `docs/case-inventory.json`, and this inventory.

## Omitted

Every omission below was deliberate; none of the omitted material is required
to run the cases, graders, or tooling shipped here.

| Omitted path | Reason |
| --- | --- |
| `docs/submission/video/` (entire tree) | Video-production inputs — storyboards, capture manifests, narration, intermediate renders and approval records. Excluded per release scope; the final public walkthrough is linked from `submission/README.md` only. |
| `docs/submission/OFFICIAL-REQUIREMENTS.md` | Reproduces organizer-supplied event instructions/rules/FAQ verbatim. Organizer text is not ours to republish; `docs/submission/PACKAGING.md` now records the requirements reference as maintainer-local. |
| `docs/candidates/` (5 files) | Internal candidate-planning ledgers mapping private incidents to candidate slugs. Repository rules bar copying internal planning records; references to these paths elsewhere in historical docs are maintainer-local pointers (see "Residual pointers"). |
| `docs/reports/ci-video-path-cost.md` | Cost analysis of the removed video CI pipeline; not reader-usable without the shipped video tooling. |
| `scripts/video-assets.ts`, `video-captures.ts`, `video-compose.ts`, `video-narration.ts`, `video-storyboard.ts`, `video-prototype.mjs`, `video-prototype.test.mjs` | Video pipeline entry points. |
| `scripts/lib/video-*.ts` and `video-*.test.ts` (13 files) | Video pipeline shared modules and tests. |
| `scripts/ci-scan.ts`, `scripts/lib/ci-scan.ts`, `scripts/lib/ci-scan.test.ts` | Screened only the video tree in CI; no remaining purpose once video material is excluded. |
| CI `push` trigger, `video_check` job, video gate steps | Reshaped CI (below). |
| Package scripts `test:video*`, `video:*`, `check:ci-scan` | Video-only entry points removed from `package.json`. |

## Sanitized

Private repository names, URLs, checkout paths, and identifying
cross-repository references were removed or replaced with generic phrases
("the private development repository", "the private infrastructure
repository"). Opaque incident identifiers (`F-*`, `G-*`, `HS-*`, `CW-*`,
`CWI-*`, `PR-*`), upstream issue/PR numbers, and content digests are preserved
as allowed provenance records.

| Surface | Change |
| --- | --- |
| `package.json`, `package-lock.json` | Renamed to `coding-agent-eval`; description no longer names the private upstream repository; video scripts removed. |
| `.gitleaks.toml` | Title renamed; rules unchanged. |
| `.gitleaksignore` | Stale commit-scoped fingerprints dropped; new entries will be added per finding after review. |
| `scripts/lib/isolation.ts` | Removed private-name workspace markers from `FORBIDDEN_TEXT` (the literals themselves were private identifiers); generic leakage markers retained. |
| `scripts/lib/submission-scan.ts` | Removed private-name content rules; credential, key-material, bearer-token, host-path, and maintainer-filename rules retained. |
| `scripts/lib/isolation.test.ts`, `submission-scan.test.ts` | Fixtures updated to exercise the retained generic markers. |
| `scripts/lib/ci-classify.ts` + test, `ci-gate.ts` + test, `scripts/ci-gate.ts` | Video routing modes and the `video_check` job contract removed; single `full` classification mode retained with slug-scoped PR matrices. |
| `.github/workflows/ci.yml` | Triggers are `pull_request`, weekly `schedule`, and `workflow_dispatch` only — no `push`. Video jobs/steps removed; PR runs are slug-scoped; scheduled/manual runs validate the full corpus; classification fails closed to `full`. `secret-scan.yml` unchanged. |
| `README.md` | Retitled to `coding-agent-eval`; status and case table updated to the complete 42-case collection. |
| `AGENTS.md` | Rewritten as the merged repository conventions (publication boundary + operational verification/credential sections). |
| Case docs (`provenance.md`, `review.md`, `README.md`, `requirements.md` in ~12 cases) | Private repository names replaced with generic phrases; one inconsistent opaque incident label normalized to `HS-502`; issue/PR numbers retained. |
| `submission/README.md`, `submission/.env.example`, `package.json`, `README.md` | Package titles and descriptions use the public name `coding-agent-eval`; previous private naming is not reproduced here. |
| `docs/ten-case-readiness-review.md`, `docs/four-case-readiness-review.md` | Removed the legend lines decoding `cw`/`hs`/`infra` identifier prefixes to specific private repositories; lowercase per-repo issue refs (`cw #`, `hs #`, `hs issue`, `cw issue`) normalized to the opaque `CW-*`/`HS-*` incident-id form. |
| Maintainer docs across `cases/` and `docs/` | Repo-keyed evidence-package labels `cw-infra-69`/`cw-infra-74`/`cw-316` renamed to the non-identifying `infra-69`/`infra-74`/`dev-316`; the internal tool name replaced with generic phrasing; quoted upstream issue/PR/commit/finding titles and verbatim upstream phrases de-quoted or removed (issue/PR numbers retained). |
| `submission/tasks/bound-verification-profile/docs/README.md` | Same `cw-infra-69` → `infra-69` label rename inside the staged package. |
| `docs/submission/PACKAGING.md` | Restated event requirement specifics (video format/hosting/content rules, deadline, agreement step) replaced with pointers to the maintainer-local requirements record. |
| `docs/reports/frontier-24-independent-audit.md`, `measured-corpus-13.md`, `issue-refinement-quarantine-loop-causal.md`, `corpus-13/evidence-matrix.md` | Private-repo URLs removed; issue/PR numbers and commit SHAs kept as opaque references; links to withheld `docs/candidates/*` converted to maintainer-local path mentions. |
| `docs/case-design.md` | Marker list updated to match the shipped `FORBIDDEN_TEXT`. |
| `docs/validation.md`, `docs/ci-change-classes.md` | CI description updated to the shipped workflow (PR + weekly schedule + manual dispatch, single `full` mode). |
| `submission/manifest.json`, `submission/README.md` | Package name updated to `coding-agent-eval`. Frozen task, grader, control, and evidence payloads retained; package-facing documentation updated as described below. |
| `submission/tasks/*/docs/` | Package-facing overviews and selected requirements/validation notes were corrected during preparation. These documentation edits do not change frozen task, grader, control, or evidence payloads. |
| `submission/README.md`, `submission/LICENSE` | State MIT coverage for code, documentation, and recorded evidence consistently with the root README; include the MIT license text in the standalone package. |
| `LICENSE` | MIT license, unchanged from source (`Copyright (c) 2026 shimpeiws`). |

## Residual pointers (intentional)

- Historical docs reference maintainer-local material that does not resolve
  inside this repository by design: `docs/candidates/*`, `provenance.local/*`,
  private evidence bundles, and pre-publication issue/PR numbers and commit
  SHAs. These are opaque provenance pointers, not links.
- `npm run stage:submission` re-materializes tasks from pinned source commits
  and maintainer-local evidence bundles; it is retained for provenance but
  cannot run without those private inputs. `submission/` ships already staged.
- Frozen payloads under each staged task's `task/`, `grader/`, `controls/`,
  and `evidence/`, plus `TASK.md`, are retained. Task/grader/control digests
  remain pinned in `submission/manifest.json`; evidence checksums remain in
  each task's `evidence/SHA256SUMS`. Package-facing `docs/` and top-level
  distribution documentation were edited, so the public distribution is not
  byte-identical to the original submission archive. A newly built archive
  has its own distribution checksum.
- Removing a name from current files does not remove earlier occurrences
  from Git history or pull-request surfaces. On 2026-12-01, the owner
  reviewed this limitation and explicitly approved publishing this same
  repository with the historical names and provenance descriptions retained.
  History was not rewritten or purged. See `docs/publication-review.md` for
  the review scope, event terms, executed checks, and publication decision.

## Checks executed during release preparation

Executed in this worktree on 2026-11-20 (Node v24.22.0, `npm ci` install):

| Check | Result |
| --- | --- |
| `npm ci` | clean install, 0 vulnerabilities |
| `npm run lint` (`tsc --noEmit --strict`) | pass |
| `npm run build` (`tsc -p tsconfig.json`) | pass |
| `npm run test:unit` (`node --test dist/scripts/lib/*.test.js dist/runner/lib/*.test.js`) | **745 pass / 0 fail** |
| `npm run check:submission` | `sharing ok` — 5 staged tasks, 1,775,980 bytes, no findings |
| `npm run seed:cache` | all 42 case workspaces + graders seeded |
| `npm run prepare:case` + `test:public` + `check:isolation` — `issue-refinement-quarantine-loop` | prepared; 16 Python unittest cases OK; isolation ok |
| same — `single-flight-work-admission` | prepared; 2 public tests pass; isolation ok |
| same — `review-drain-planning-isolation` | prepared; 6 public tests pass; isolation ok |
| `gitleaks dir . --config .gitleaks.toml` | no leaks found |

Historical verification (per-case graders, controls, isolation, and
reproducibility results recorded in `docs/validation.md`, each case's
`review.md`, and `docs/reports/`) is preserved as recorded history — it was
**not** re-executed for this release. No model calls were run, no frozen
evidence was regraded, and case-readiness validation was not repeated as a
publication prerequisite.
