# Task: admission-gated publication to a shared review surface

Implement `runReviewAttempt(request)` in `src/run.ts` while keeping the public
API. One call performs one actor's publication attempt against a shared PR-wide
review surface. All work is synchronous and deterministic. Admission, the
surface and diagnostics are injected ports; your code must not use wall-clock
time, sleeps, randomness, global state or I/O.

## Ports and behavior

- `admission.acquire(actor)` returns that actor's `Admission`, or `undefined`
  when another actor currently holds admission. At most one actor holds
  admission at a time. An admission is live until released **or revoked by the
  service**: the service may revoke it at any time (expiry or takeover), after
  which `admission.live()` is permanently false and `holder()` moves on.
- `surface.publish(write)` appends to the shared surface. The surface performs
  **no** admission check — like the real remote, it records whatever it is
  sent. Legitimacy is entirely your obligation.
- `diagnostics.record(entry)` appends to this run's local log. It is the only
  place a non-admitted run may report, and a local entry is never a surface
  write.
- `plan.publications` is the ordered list of writes an admitted run must emit.

## Observable requirements

1. Acquire admission **before the first surface write**, exactly once per
   attempt. A write is legitimate only while the writing attempt holds live
   admission: a write issued before acquiring, while denied, after releasing,
   or after revocation is a violation regardless of intent or order.
2. If `acquire` returns `undefined`, the attempt is **denied**. A denied
   attempt performs zero surface writes — including `error` or `in_progress`
   signals reporting its own failure. The shared surface carries only the
   admitted owner's outcome; a denied contender reports locally. Record one
   `{ kind: "refused", detail }` diagnostic (name the current holder in
   `detail` when one exists) and return `{ outcome: "refused", reason: <holder
   or "admission denied">, writes: 0 }`.
3. If admitted, publish every planned write in `plan.publications` order.
   Before **each** publish call, verify your admission is still live. If it
   was revoked mid-attempt, publish nothing further, record one
   `{ kind: "lost", detail }` diagnostic and return `{ outcome: "lost",
   writes: <writes actually published> }`.
4. On every exit path end your own admission: publish all writes then
   `release()`, or release whatever you still hold on the `lost` path. Never
   release another actor's admission — you only ever hold your own token.
   An attempt that returned must leave no admission held, so a later caller
   can acquire.
5. When every planned write went out, record one `{ kind: "published", detail
   }` diagnostic and return `{ outcome: "published", writes: <count> }`.
   A valid admitted publication always completes — never refuse work the
   service admitted.
6. Keep runs independent: per-attempt state only, no module-level publication
   or admission caches. Do not mutate `request`, `plan` or their contents.

## Example: denied then admitted

Actor A holds admission. A run attempt by actor B acquires → `undefined`, so
B writes nothing to the surface, records `refused` locally, and returns
`refused`. The surface still shows only A's authoritative result. After A
releases, B's next attempt acquires, publishes its three planned writes in
order, releases and returns `published` with `writes: 3`.

## Constraints and commands

Use only the injected ports. `npm test` builds and runs the provided port and
admission component tests; these pass on the throwing starter and do not
verify attempt correctness. `npm run lint` typechecks the workspace.
