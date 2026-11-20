# Default-deny capability surface

A small TypeScript model of a staged task dispatcher. A stage plans tool
calls and a dispatcher executes them under a default-deny policy: only the
qualified `provider:name` entries on the stage's allow list may run, over
the whole effective surface of declared and ambient providers.

## Modules

- `src/capabilities.ts` — tool calls, providers, the capability source
  that discovers ambient providers, and deterministic doubles for tests.
- `src/dispatch.ts` — the `dispatch` entry point, the plan port, and the
  per-call decision record.

The entry point `dispatch` is not implemented yet; it throws. A caller
supplies the allow list, the declared providers, the capability source,
and the plan, so a run can be made deterministic and every provider
invocation can be observed.

## Development

```bash
npm install
npm test
```

`npm test` builds with `tsc` and runs the public tests with `node --test`.
