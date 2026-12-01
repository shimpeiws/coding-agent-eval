# AGENTS.md — coding-agent-eval

## Scope and language

- This repository holds reproducible coding-agent diagnostic cases. Each case
  separates an agent-visible workspace from maintainer-only grading material;
  see `docs/case-design.md`.
- The initial release includes all 42 cases and existing tooling and
  historical evidence.
- All repository content (docs, code, tests, commits, PR titles and bodies) is
  written in English. Commit messages: English, imperative mood.
- Preserve existing architecture, case contracts, file layout and recorded
  outcomes wherever possible.
- Do not run model calls, regrade frozen evidence or repeat case-readiness
  validation as a publication prerequisite.

## Verification

- `npm run lint` — strict TypeScript check (`tsc --noEmit --strict`); must
  pass clean.
- `npm test` — builds the tooling with `tsc`, runs
  `node --test dist/scripts/lib/*.test.js`, then runs `check:workspaces` over
  every case workspace (prepare, install, build, public tests). A case
  workspace that does not build fails `npm test`.
- Per case: `npm run check:isolation -- <slug>` must report no findings.
- `npm run check:submission` — scans the shareable `submission/` staging tree;
  must report no findings before packaging.

## Live-run credentials

- Anthropic trials authenticate with an API key stored outside the repo at
  `~/.config/coding-eval/anthropic-api-key`. Export it into the shell that
  runs `npm run experiment -- --run` or `npm run trial` —
  `export ANTHROPIC_API_KEY="$(cat ~/.config/coding-eval/anthropic-api-key)"`.
  The file is mode 600 and must stay outside the repository; never copy its
  value into the repo, a record, a journal, or a commit.
- Codex trials use the `codex-auth-file` credential bridge against
  `~/.codex/auth.json`; no env export is needed.

## Publication boundary

- Every commit and all repository surfaces must be suitable for eventual
  public access, even while visibility is private.
- Never include private repository names, owner/name identifiers, URLs, clone
  commands, checkout paths or identifying cross-repository issue/PR
  references.
- This includes source, manifests, examples, tests, filenames, branches,
  tags, commits, issues, pull requests, comments, CI logs and release
  artifacts.
- Describe technical mechanisms self-containedly. Preserve non-identifying
  opaque incident identifiers and content digests.
- Keep internal source mappings outside this repository. Do not copy internal
  planning records.
- Exclude secrets, credentials, customer details and private raw execution
  artifacts.
- Sanitize evidence only when necessary for publication. Label transformed
  distributions honestly and document changed digests.
- On 2026-12-01, the owner approved retaining reviewed historical names
  and provenance descriptions in existing commits and pull-request surfaces
  for v0.1.0. This exception is limited to that reviewed history; it does not
  permit new disclosures or credentials, personal data, or private raw artifacts.
  See `docs/publication-review.md` for the publication decision.
- See `docs/confidentiality.md` for the underlying policy and
  `docs/distribution-inventory.md` for what was included, omitted, or
  sanitized for this release.

## Evaluation boundaries

- `cases/<slug>/workspace/` is agent-visible. `cases/<slug>/grader/`,
  `cases/<slug>/controls/`, `cases/<slug>/intermediate/`,
  `cases/<slug>/provenance.md`, `cases/<slug>/review.md`, and
  `cases/<slug>/case.json` are maintainer-only and must never reach an agent
  workspace. The grader evaluates the submitted workspace; it must not import
  or execute a reference implementation while grading a submission.
- Publishing grading material does not authorize copying it into
  evaluated-agent workspaces.
- Preserve frozen historical graders and requested-versus-resolved model
  identities.
- Distinguish recorded historical verification from any checks actually
  executed during release preparation.
- `submission/` is the shareable package staging tree: the confidentiality
  policy applies end to end, and no maintainer-only material may enter it.
  `docs/submission/` holds maintainer-side packaging docs.

## Release

- Keep live execution opt-in: the trial runner and experiment protocol are
  maintainer-driven machinery; no paid or live model call runs in CI.
- Do not change repository visibility or publish a release before the owner
  confirms post-announcement timing.
