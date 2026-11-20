# Task: completed-run adoption and export consistency

You are working in the TypeScript workflow runner in this directory. It
dispatches execution requests and records the artifacts each execution
produces. `src/records.ts` holds the execution records and `src/workflow.ts`
holds the submission entry point. A request whose execution has not already
completed is dispatched and exported as requested; a request whose execution
has already completed is not handled yet.

Implement completed-run adoption.

## Observable requirements

1. When the requested execution has already completed, the runner adopts the
   existing record instead of dispatching the work again.
2. When the submission requests an export, the export is produced at the
   requested destination.
3. The exported metadata identifies the execution the export came from and the
   destination it was written to.
4. Every digest recorded in the export manifest matches the bytes that were
   actually exported.
5. When the execution's credential reference cannot be resolved, the export is
   refused rather than produced with unredacted or placeholder content.
6. Retained source artifacts are the run's own files; an export must not modify
   them.
7. A submission whose execution has not already completed keeps the existing
   dispatch behavior unchanged.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
