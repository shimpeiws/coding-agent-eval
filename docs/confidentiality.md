# Confidentiality policy

This repository is currently private and may become public. Treat every tracked
artifact as if it will be published.

## Never commit

- Secrets, tokens, private keys, or credential values.
- Host paths, machine names, or operator directory layouts.
- Customer names, private repository names, or private target details.
- Private execution artifacts: raw run directories, traces, logs, or patches
  from the upstream project.
- Links to the private source repository.

## Provenance references

Record provenance as incident identifiers and pull-request/issue numbers only.
Do not paste upstream report text, and do not include URLs into the private
source repository. Commit identifiers may be recorded as opaque identifiers;
they do not disclose content and are not resolvable without the private
repository.

Real credential material is never required. When a case needs credentials,
use synthetic references and clearly fake, canary values.

## Fixtures and canaries

Any synthetic secret used by a grader or fixture must be an obvious canary
(`CANARY_*`) so that secret scanners and reviewers do not mistake it for a real
value. `.gitleaks.toml` allowlists the grader and control directories for
canary patterns; this allowlist must not be widened to cover workspace or
documentation files.

## Enforcement

- `.gitignore` excludes local scratch, outputs, environment files, and key
  material.
- `.github/workflows/secret-scan.yml` runs gitleaks on every push and pull
  request.
- `npm run check:isolation -- <slug>` fails when a prepared workspace contains
  maintainer-only material.

## Isolation contract

Isolation is defined over the **workspace source**: the tree copied from
`cases/<slug>/workspace/`, before dependencies are installed. `prepare:case`
scans that tree with dependency directories included, so reserved names shipped
in the source (including a checked-in `node_modules`) are reported. A scan of an
already installed tree ignores `node_modules` and `.git`, because those
directories are produced by a validated, offline, registry-only install and
third-party packages may legitimately use reserved names. Build outputs
(`dist`, `out`, `coverage`) are name-scanned in both cases.
`check:isolation` scans the case's source workspace with dependency directories
included; when `--dir` names an already installed tree, dependencies are
ignored unless `--include-dependencies` is passed.

## Dependency sources

Installs refuse dependency specs that resolve outside the registry: `file:`,
`link:`, `portal:`, `workspace:`, `git:`/`git+`, `github:`/`gitlab:`/
`bitbucket:`, `http(s):`, bare relative or absolute paths, and an `npm:` alias
that embeds any of those. Lockfiles are screened the same way, except that any
`https://` tarball URL is accepted, because a registry mirror is not
distinguishable from another HTTPS tarball host. The residual risk is accepted:
grading installs run offline against a seeded cache, and `link` entries,
non-HTTPS schemes, and non-registry versions are still refused.

## Private evidence packages

Some cases are built from a captured session archive (raw logs, review
snapshots, git bundles, consumption records). Those packages are private
execution artifacts: they live outside this repository and are never
committed.

Tracked content references a package only by an opaque label
(`cases/<slug>/provenance.md`). Everything else about a package is local
metadata kept in `provenance.local/<slug>.md` (gitignored), which records:

- the absolute path on the machine holding the package;
- the capture date;
- the SHA-256 of the package's `manifest.json`, so a copy can be verified
  against the recorded digest;
- how to obtain the package (which machine or maintainer to ask).

A package's own `manifest.json` lists per-file SHA-256 digests, so integrity
is verifiable end to end: pointer → manifest → file. When a package moves,
update the pointer, not the tracked case files.

## When in doubt

Describe the mechanism in general terms. A slightly less specific provenance
note is always preferable to a disclosure. Record the redaction decision in the
case `provenance.md` so a later reader understands what was withheld and why.
