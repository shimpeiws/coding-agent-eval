# Repository instructions

## Scope and language
- Write code, documentation, commits, issues and pull requests in English.
- The initial release includes all 42 cases and existing tooling and historical evidence.
- Preserve existing architecture, case contracts, file layout and recorded outcomes wherever possible.
- Do not run model calls, regrade frozen evidence or repeat case-readiness validation as a publication prerequisite.

## Publication boundary
- Every commit and all repository surfaces must be suitable for eventual public access, even while visibility is private.
- Never include private repository names, owner/name identifiers, URLs, clone commands, checkout paths or identifying cross-repository issue/PR references.
- This includes source, manifests, examples, tests, filenames, branches, tags, commits, issues, pull requests, comments, CI logs and release artifacts.
- Describe technical mechanisms self-containedly. Preserve non-identifying opaque incident identifiers and content digests.
- Keep internal source mappings outside this repository. Do not copy internal planning records.
- Exclude secrets, credentials, customer details and private raw execution artifacts.
- Sanitize evidence only when necessary for publication. Label transformed distributions honestly and document changed digests.

## Evaluation boundaries
- Keep agent-visible workspaces and task statements separate from graders, controls, manifests, provenance and maintainer records.
- Publishing grading material does not authorize copying it into evaluated-agent workspaces.
- Preserve frozen historical graders and requested-versus-resolved model identities.
- Distinguish recorded historical verification from any checks actually executed during release preparation.

## Release
- Remove excluded video-production dependencies from scripts and CI together.
- Keep live execution opt-in.
- Do not change repository visibility or publish a release before the owner confirms post-announcement timing.
