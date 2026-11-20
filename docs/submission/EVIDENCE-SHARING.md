# Evidence-sharing checklist

Applied to `submission/` before every packaging run. The mechanical half is
`npm run check:submission`; the judgement half is this list. Both must pass
before the ZIP is produced. See `docs/confidentiality.md` for the underlying
policy — the submission tree is held to the strictest reading of it, because
it leaves the repository.

## Mechanical gate

```bash
npm run check:submission
```

The scanner reports, per file: credential-shaped tokens, private upstream
names or links, host paths, maintainer-only filenames (`provenance.md`,
`case.json`), environment files, key material, raw `.log` files, dependency
directories, symlinks, and files it cannot read or decode as UTF-8. It also
verifies each `tasks/<slug>/` carries `task/` + `grader/` + `controls/` and
re-runs the workspace isolation contract inside every `task/` tree. Any
finding blocks packaging.

## Manual checklist

Per packaging run, confirm each item and record the run below:

- [ ] **Agent/maintainer separation inside each task.** `task/` is exactly what
      an evaluated agent may see; `grader/` and `controls/` sit beside it.
      Spot-check that no grader logic, invariant text, or expected-answer
      material is visible from `task/`.
- [ ] **Evidence is sanitized.** Transcripts and records under `evidence/`
      contain no raw upstream logs, no host paths, no operator directory
      layout, and no private repository names or links. Provenance is stated
      as incident identifiers and PR/issue numbers only.
- [ ] **No real credentials anywhere** — including inside frozen submissions,
      transcripts, configs, and lockfiles. Synthetic secrets are `CANARY_*`
      only. gitleaks CI must also be green on the commit that packages.
- [ ] **Data rights.** Every bundled dataset, transcript, and fixture is
      original, synthetic, or licensed for sharing; third-party material is
      identified as non-original (Participant Agreement requirement).
- [ ] **Links are external-reviewable.** Any URL shipped in the package opens
      without authentication — no links into private repositories or private
      storage.
- [ ] **Disclosure is complete.** Prior work, data licences, and the author's
      review of AI-assisted task/reference/grader work are stated in
      `submission/README.md`.
- [ ] **Unshareable dependencies are stated.** If reproduction needs an
      external account, model, or artifact that cannot be shared, the README
      states that limit precisely rather than implying full reproducibility.

## Run record

| Date | Commit | Check output | Manual items | Reviewer |
| --- | --- | --- | --- | --- |
| 2026-11-01 | scaffold commit on `issue-59-agent` | `submission: sharing ok` (0 findings, 0 tasks) | separation/layout verified on empty scaffold; content items pending task staging | agent run (issue #59) |
