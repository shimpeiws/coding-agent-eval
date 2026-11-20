# Publication admission workspace

Implement `runReviewAttempt(request)` under the full task contract. The
provided port/admission component tests pass on the throwing starter; they do
not establish that publication authority is enforced. `npm test` builds and
runs these tests; `npm run lint` typechecks. Node 24, no services or runtime
libraries required. Admission, the shared surface and diagnostics are injected
dependencies.
