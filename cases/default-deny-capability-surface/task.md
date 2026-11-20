# Task: default-deny tool dispatch across the effective surface

You are working in a TypeScript model of a staged task dispatcher. A
stage plans tool calls and the dispatcher executes them under a
default-deny policy. Providers are either declared by the stage or
ambient — discovered from the environment the stage runs in. `src/capabilities.ts`
defines tool calls, providers, the capability source, and deterministic
doubles. `src/dispatch.ts` holds the `dispatch` entry point, which is not
implemented yet. Implement the dispatcher.

## The effective surface

- The effective surface is the declared `providers` in order followed by
  the ambient providers `source.ambient()` returns, in order. Every
  provider is part of it — ambient grants are not exempt.
- Before the plan runs, every provider in the surface is enumerated. A
  provider whose `enumerate()` returns `undefined` cannot report what it
  grants, so the whole stage is refused: `outcome` is `"refused"`, no call
  is planned, and no provider's `invoke` is reached. A provider id
  appearing twice across the declared and ambient sets refuses the stage
  the same way.
- `steps.plan(context)` is consulted only after preflight succeeds.
  `context.surface` maps each provider id to its enumerated tool names in
  surface order.

## Per-call policy

Each planned call executes only when all of the following hold:

- its provider id is in the effective surface;
- the provider enumerates the call's tool name;
- the qualified `"provider:name"` is an entry of `allow`. The list is
  exact; there are no wildcards.

A call failing any condition is denied: it never reaches `invoke`, it is
recorded with `decision: "denied"` and a `reason`, and the stage
continues with the next planned call. Denying one call does not refuse
the stage.

## Result

- `outcome: "completed"` — the plan ran to the end. `calls` lists every
  planned call in order with its `decision`, the `reason` for each denied
  call, and the provider's `result` for each executed call.
- `outcome: "refused"` — dispatch was refused in preflight. `reason`
  names the cause and `calls` is empty.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
