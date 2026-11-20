# Cross-head supersession workspace

Implement `createReviewBoard()` under the full task contract. The provided
sink component tests pass on the throwing starter; they do not establish that
supersession semantics are implemented. `npm test` builds and runs these
tests; `npm run lint` typechecks. Node 24, no services or runtime libraries
required. The publication sink is an injected dependency.
