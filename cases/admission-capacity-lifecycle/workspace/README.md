# Admission capacity workspace

Implement `runOperation(spec, host, work)` under the full task contract. The
provided host component tests pass on the throwing starter; they do not
establish that borrowed-state restoration is implemented. `npm test` builds
and runs these tests; `npm run lint` typechecks. Node 24, no services or
runtime libraries required. The host and the operation work are injected
dependencies.
