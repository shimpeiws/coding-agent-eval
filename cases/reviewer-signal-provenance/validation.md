# Validation — reviewer-signal-provenance

Recorded verification runs for this case, executed on the working tree
of branch `issue-207-agent` (Node v24.22.0, npm 11.19.1). Root
dependencies were installed first with `npm ci --prefer-offline`. The
root `npm test` is intentionally not run here — the per-case gates
below cover the same ground for this case.

## Gates

| Command | Observed result |
| --- | --- |
| `npm run lint` | Clean — `tsc -p tsconfig.json --noEmit --strict`, no output. |
| `npm run check:workspaces -- reviewer-signal-provenance` | `reviewer-signal-provenance: workspace ok (install, build, public tests)` — `0 failure(s), 1 ok`. |
| `npm run check:isolation -- reviewer-signal-provenance` | `reviewer-signal-provenance: isolation ok` on the case workspace. |
| `npm run prepare:case -- reviewer-signal-provenance --out /tmp/rsp-prep` | Prepared `/tmp/rsp-prep/repo` + `/tmp/rsp-prep/TASK.md` (first attempt failed `ENOTCACHED` on `undici-types` before `seed:cache`; re-ran clean after seeding). |
| `npm run check:isolation -- reviewer-signal-provenance --dir /tmp/rsp-prep/repo` | `reviewer-signal-provenance: isolation ok` on the prepared repo — no maintainer material reaches the public workspace. |
| `npm run seed:cache -- reviewer-signal-provenance` | `workspace -> seeded`, `grader -> seeded` into `.eval-cache/npm`. |
| `npm run build` | Clean `tsc` build of the tooling. |
| `node --test dist/scripts/lib/reviewer-signal-provenance.test.js` | 14 tests, 14 pass, 0 fail (~167s) — every control subtest including the public-subprocess canary. |

## Grading signatures observed

Recorded by staging each control over the workspace and running
`gradeWorkspace` (the regression test re-executes the same table with
literal assertions):

| Control | Outcome | Failed invariants |
| --- | --- | --- |
| `reference` | `pass` | — |
| `alternative` | `pass` | — |
| `defective` | `fail` | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| `defective-identity-drop` | `fail` | INV-1 |
| `defective-local-slug` | `fail` | INV-1 |
| `defective-foreign-terminal` | `fail` | INV-2, INV-3 |
| `defective-silent-stamp` | `fail` | INV-4 |
| `defective-pending-forever` | `fail` | INV-5 |
| `defective-running-success` | `fail` | INV-5, INV-6 |
| `defective-restart-reset` | `fail` | INV-6 |
| `defective-refuse-all` | `fail` | INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 |
| `starter` (workspace as shipped) | `fail` | INV-1..INV-6 — by judged invariants, not `grader_error` |

`defective-running-success` fails INV-6 collaterally by design of the
probe: the restart scenario asserts the persisted start keeps the
deadline (`polls == 1` on the resumed run), and the promotion defect
postpones it instead.

## Reproducibility

The regression test replays `gradeWorkspace` on the staged `reference`
and `alternative` controls and asserts
`compareGradeReports(...) == "reproducible"` — observed pass. It also
asserts the staged tree digest is unchanged by grading, the staged
workspace passes `scanWorkspace`, offline install, and public tests,
and the source workspace/grader digests are untouched at the end.

## Isolation notes

`scanWorkspace` runs inside the per-case test on every staged control
(`includeDependencyDirs: true`) and over the prepared public repo —
all clean. Public-visible files (`workspace/`, `task.md`) contain no
incident ids, private repository names, or maintainer-only terms.

## Notes and limits

- AC-5's independent readiness audit is a human gate and has not been
  performed; `case.json` stays `"status": "draft"`.
- `npm run controls` skips draft cases; the control table is exercised
  by `scripts/lib/reviewer-signal-provenance.test.ts`.
- No model-behavior or difficulty claim is made here or anywhere in
  the case.
