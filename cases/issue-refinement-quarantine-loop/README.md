# issue-refinement-quarantine-loop

Mode A evaluation case. A periodic issue-refinement audit pipeline
(collect → prescreen → judge → parse → validate → apply → persist) flags an
issue, a human dismisses the flag, and the next scan re-quarantines it —
because the pipeline never records that a human resolved the finding.

- **Status:** `ready` (independently reviewed; see review.md)
- **Incident:** `HS-502` (upstream incidents #502 / #313, opaque label)
- **Runtime:** Python ≥ 3.11 standard library only; zero npm dependencies

## Layout

| Path | Visibility | Contents |
| --- | --- | --- |
| `workspace/` | agent | `refine/` pipeline slice, fakes, public unittest suite, `scripts/demo_repro.py`, zero-dep npm shim |
| `task.md` | agent | public contract: slice, judge protocol, five frozen policy choices, requirements R1–R5 |
| `grader/` | maintainer | scenario driver + protocol fakes; runs each cycle in a fresh subprocess |
| `controls/` | maintainer | `reference`, `alternative`, a per-issue directory layout variant, `defective`, seven single-defect variants |
| `requirements.md` | maintainer | requirement → invariant → check map |
| `provenance.md` | maintainer | evidence and reconstruction record |
| `validation.md` | maintainer | validation commands and outcomes |

## What the task asks

Repair the controller so that a human dismissal durably suppresses the
dismissed finding, post-dismissal findings produce renewal proposals instead
of automatic re-quarantine, and renewals complete only on authorized human
confirmation plus a human label write — while every retained protection
(exclusion, protected labels, notification-before-label, fallback, dedup,
caps, sanitization, corruption handling, verified close) stays intact.

The judge is injected. The case measures controller behavior against
emitted findings, not semantic judge quality.

## Quick look

```sh
cd workspace
npm test                                  # public protocol tests (green on starter)
PYTHONPATH=. python3 scripts/demo_repro.py   # prints LOOP REPRODUCED on starter
```

## Design and provenance

Implementation follows the approved candidate design at
`docs/candidates/issue-refinement-quarantine-loop.md` and the causal
reconstruction at `docs/reports/issue-refinement-quarantine-loop-causal.md`.
No upstream code, prose, URLs or private artifacts are included; fixtures
are sanitized reconstructions of the public mechanism.
