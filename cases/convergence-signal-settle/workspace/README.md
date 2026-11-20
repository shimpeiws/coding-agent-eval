# Convergence gate

A small TypeScript model of a post-push convergence gate. Before a change
may be treated as converged, the gate waits for the external signals its
configuration requires — check runs, commit statuses, and reviews — to
report success for the change's current head.

## Modules

- `src/signals.ts` — the signal surfaces and verdicts, the observation
  shape, the `SignalFeed` port, the expected-signal configuration, and
  `ScriptedSignalFeed`, a deterministic feed double for tests.
- `src/converge.ts` — the `converge` entry point, the outcome type, and
  the result shape. The entry point is not implemented yet; it throws.

Each `feed.poll()` call is one tick on the gate's logical clock; there
are no real-time waits. The remote may report a new head at any poll, and
observations carry the head they were reported for.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
