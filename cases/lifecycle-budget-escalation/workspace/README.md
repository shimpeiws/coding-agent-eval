# Lifecycle budget workspace

Implement `runLifecycle(policy, clock, executor)` under the full task contract.
The provided clock/API component tests pass on the throwing starter; they do
not establish that lifecycle accounting is implemented. `npm test` builds and
runs these tests; `npm run lint` typechecks. Node 24, no services or runtime
libraries required. Execution and clock advancement are injected dependencies.
