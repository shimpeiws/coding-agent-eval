# issue-refinement-quarantine-loop workspace

Deterministic Python slice of an issue-refinement audit pipeline:
collect -> prescreen -> injected judge -> parse -> validate -> apply ->
persist. Standard library only; no network, scheduler or external services.

## Run the public tests

```sh
npm test            # or: python3 -m unittest discover -s tests -p 'test_*.py' -v
```

## Watch the reproduction

```sh
PYTHONPATH=. python3 scripts/demo_repro.py
```

The demo flags an issue, removes the quarantine label the way a human
dismissal does, and scans again. On this slice the second scan re-applies the
label — the loop mechanism the case reproduces.

## Layout

- `refine/` — pipeline modules (`pipeline` orchestrates one `run_cycle`)
- `refine/fakes.py` — agent-visible `FakeTracker`, `FakeClock`, `CannedJudge`
- `tests/` — public protocol and retained-behavior tests
- `scripts/demo_repro.py` — deterministic replay of the flag/dismiss/flag loop
