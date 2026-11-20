# Task: coordinator-bound verification profiles

You are working in a TypeScript model of a remote-execution pipeline. A
coordinator dispatches bounded work to an isolated executor and, in a separate
explicit step, publishes the run's evidence. The executor is untrusted: it can
create and modify anything inside its own workspace tree, including directory
entries. A small privileged helper runs outside the executor and stages trusted
inputs, reads back evidence, and assembles the publication archive.

Today every publication run executes the verifier with no supplemental checks,
and the pipeline refuses to publish a run whose verification record has no
checks at all. Operators need the coordinator to attach a verification profile
— a bounded JSON document declaring named commands and whether each is required
— so that verification runs real checks without letting the executor choose
what gets executed.

## Observable requirements

1. A publication given a valid profile runs the profile's checks and, when its
   required checks pass, completes through the publication and evidence-export
   steps. The exported evidence identifies which checks ran and binds them to
   the supplied profile.
2. A publication without a profile behaves exactly as it does today: a run
   whose declared checks pass publishes normally.
3. Profiles that are valid under the profile specification — including ones
   that do not end in a newline and ones at the maximum accepted size — are
   accepted and processed normally.
4. Supplemental check commands come only from a profile the coordinator
   supplied through the controlled input path. Nothing the executor can write
   ever supplies commands.
5. The publisher uses a profile only when the staged bytes correspond to the
   digest the coordinator recorded for that run. A missing, replaced, or
   malformed profile fails closed before any verification runs.
6. The privileged helper never writes or reads trusted bytes through a path
   whose components the executor controls.
7. The profile bytes used for verification, the recorded binding, and the
   bytes shipped in the exported evidence correspond to one another; an
   auditor can verify that correspondence from the archive.
8. Exported verification records are shape-validated and size-bounded.
9. A publication recorded as bound whose verification record contains no
   supplemental-check evidence is rejected at export.
10. A run with no declared or supplemental checks still fails closed.
11. Retrying a publication preserves the binding and never reuses evidence
    from an earlier attempt.
12. A publication whose verification record reports failure is refused; a
    bound run cannot publish on a failed verification.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Fail closed: every refused path produces an explicit failure classification.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
