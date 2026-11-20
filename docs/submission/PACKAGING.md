# Packaging runbook — micro1 Eval Hackathon submission

Maintainer-side procedure for turning `submission/` into the submitted
artifacts. Companion docs: the maintainer-local requirements record
(verified format and deadlines; not shipped — it reproduces
organizer-supplied instructions), `EVIDENCE-SHARING.md` (sharing gate),
`submission/REPRODUCTION.md` (third-party reproduction steps).

## Status vs upstream work

Snapshot: main `813205806129fbf5d16d26e92e2f15ee69840f36`
(2026-11-03), including merged PR #182. The five-case internal target has
been reached; task count is no longer the packaging blocker.
`docs/reports/admission-matrix.md` supplies per-case results, controls and
evidence references. Its aggregate provisional counts disagree with its
individual rows; reconcile final status in #85 rather than copying a final
count into the submission.

The selected candidates are bound-verification-profile, durable-review-state,
review-drain-planning-isolation, workflow-path-authority-conflict, and
planner-mcp-allowlist-enforcement. Their counts and bounded failure claims
are recorded in `submission/README.md`. The fifth is an audit serialization
mismatch with correct permission decisions; explicitly review its significance
before final selection. No replacement is selected by this documentation update.

| Work | Current status | Remaining gate |
| --- | --- | --- |
| Five distinct observed-failure tasks | Internal matrix target reached; results summarized | Final fairness/significance review and selection freeze (#85/#59) |
| Offline replay | Source-reported replays for all five; PR #182 batch 24/24, 2,350 checksums; review-drain 6/6, 583 checksums | Third-party retrieval and clean-environment packaged replay |
| Claim and counterevidence | Per-case failures, passes and limitations documented | Bounded cross-case synthesis (#78); no model ranking |
| Task and evidence staging | Five tasks staged via `npm run stage:submission`; 30 frozen trials packaged and replayed 30/30; deterministic ZIP builds | Reviewer clean-checkout run of `REPRODUCTION.md` end to end |
| Evidence access | Every frozen submission ships inside the package; source bundles remain maintainer-local | Durable reviewer-accessible artifact IDs, hashes, retention and retrieval instructions for all five (human retrieval gate — see admission matrix) |
| Official format | Instructions tab verified 2026-11-04 (#185, maintainer-local requirements record) | Propagate new requirements to the package: `.env.example`, README embeds video link + description, README 8-section list |
| ZIP, video, short description | Pending | Complete evidence, staging, disclosures and fresh reproduction |

Do not change historical task bytes, grades or denominators. The latest batch
records post-freeze grader refinements for its two solved cases; preserve
that disclosure and the frozen identities when assembling evidence.
Full Claude tool histories are unavailable in the durable-state evidence:
state that limitation instead of reconstructing a transcript.

## Procedure

1. **Select.** Edit `submission/manifest.json` — the versioned selection
   manifest is the only place tasks, pinned digests, and packaged trials are
   declared. `npm run check:submission` rejects a manifest that fails
   validation, and any candidate swap is a reviewed manifest diff.
2. **Stage tasks.** `npm run stage:submission -- --evidence-root <bundles>`
   materializes each selected case from its pinned source commit (`git
   archive`), verifies every staged digest against the manifest, sanitizes
   shareable trees, grades every declared control into
   `controls/EXPECTATIONS.json`, and copies + checksums the frozen
   submissions and verdicts. `--evidence-root` points at the maintainer-local
   directory holding the bundles named by `evidence.bundle_dir`;
   `--case <slug>` restages one task; `--skip-control-runs` reuses the
   previously recorded EXPECTATIONS.json.
3. **Sharing gate.** `npm run check:submission` must be clean: confidentiality
   scan, manifest vs staged-tree digest checks, evidence SHA256SUMS, and
   `task/` isolation. Then work the `EVIDENCE-SHARING.md` manual checklist
   and record the run.
4. **Independent reproduction.** From a clean checkout or an isolated copy of
   the package, a reviewer follows `submission/REPRODUCTION.md` end to end and
   records commands and observed outcomes in its run log.
5. **Build the ZIP.** `npm run pack:submission` writes a deterministic
   (byte-identical on identical input) archive to `out/submission.zip`,
   re-inflates every entry to verify it, and reports the sha256 and size —
   the archive must stay under 50 MB (`check:submission` reports the tree
   size too). Password-protected ZIPs are not supported by the upload form;
   the deterministic archive is unprotected. Include a `.env.example` at the
   `submission/` root so it lands at the ZIP root, listing any keys needed
   (values omitted) — even if it only states that no keys are required.
6. **Video.** <= 5 minutes, hosted where anyone with the link can open it
   without requesting access or logging in (YouTube public/unlisted, Drive,
   Loom, Vimeo); covers the problem and why it matters, how the eval works
   and is graded, and what results show incl. where frontier models fail.
   Submit a link only — never the file. No face required; an AI-generated
   voice is fine. Verify the link in a private/incognito session, and embed
   the same link in `submission/README.md`.
7. **Short description.** A few sentences on the domain, the gap found and
   the key finding. The identical text must also appear in
   `submission/README.md` (Instructions requirement, verified 2026-11-04).
8. **Final format check.** The Instructions tab was verified on 2026-11-04
   (#185) — follow the artifact table, 8-item README list and official
   checklist in the maintainer-local requirements record. Re-open the tab once before
   upload in case requirements change. Deadline: Nov 9, 2026, 05:15 GMT
   (Nov 8, 9:15 PM PT); only the latest complete submission is evaluated.
   Accept the micro1 Participant Agreement at submission (#190).

## What is deliberately not in the ZIP

- `docs/submission/` itself (this runbook, the requirements record, the
  sharing checklist) — maintainer-side material.
- Anything outside `submission/`: source cases, experiments, runner tooling,
  and all maintainer-only case material stay in the repository.
- Dependency directories, logs, environment files, key material — enforced by
  `check:submission` and `.gitignore`.
