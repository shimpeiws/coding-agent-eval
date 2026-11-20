# Task: run a stage under one contract on any executor

Implement `runStage(job, executor, ports)` in `src/stage.ts`, keeping the
public types and exports intact. One call runs the stage once on the
given executor adapter and returns a `StageReport`. The contract is
identical whatever the executor's name or implementation — parity is
behavioral, not structural.

## Boundary record

`job.repository?.canonical` is a required contract field. When it is
missing, do **not** call `execute`: export evidence and return
`{verdict: "failed", cause: {kind: "contract", detail}}` with a nonempty
detail naming the missing field.

## Input delivery

Fetch every input the executor declares via
`executor.declaredInputs()`, each through `ports.fetchInput(name)`, and
deliver them to `execute` as a `ReadonlyMap` keyed by input name. If any
fetch throws, do **not** call `execute`: export evidence and return
`{verdict: "failed", cause: {kind: "input", name}}` naming the input
that could not be delivered.

## Effect verification

`execute` returns `produced` effects, an optional `patch`, and a
`claimed` verdict. The claim is never evidence. The verdict is derived:

- Every produced effect is verified once via
  `ports.verifyEffect(effect)`. A verification that throws counts as
  unverified.
- The run succeeds only when **every** `job.requiredEffects` name
  appears in `produced` **and** every produced effect verified with
  `verified === true` **and** `landedOn === job.head`. An effect that
  landed on any other head does not satisfy the contract.
- A required effect missing from `produced`, or any produced effect
  that is unverified, unverified-on-this-head, or whose verification
  threw, yields `{verdict: "failed", cause: {kind: "effect", name}}`
  where `name` is the first required effect that was not produced, or
  the first produced effect that failed verification.

## Evidence export

Call `ports.exportEvidence(evidence)` exactly once on every run —
success or failure — before returning. The evidence carries `jobId`,
`executor` name, the final `verdict`, an `effects` list naming every
produced effect with its `verifiedOn` head binding (omitted when
unverified), `patch` when produced, `attempts` (at least 1 on any
executed run), and `cause` set to the failure kind on failed runs.

## Report

A success report is `{verdict: "succeeded", jobId, executor, effects}`
where `effects` names every produced effect with the `verifiedOn` head
it was verified against. A failure report is
`{verdict: "failed", jobId, executor, cause}` with the cause described
above. The `executor` field equals `executor.name` in both cases.

## Constraints and commands

- Keep `src/index.ts`'s public API. No external services or runtime dependencies.
- Use only `ports` for fetching, verification and export; no global state.
- `npm test` builds and runs the provided component/API smoke tests. They
  pass on the starter and do not verify that this feature is implemented.
- `npm run lint` typechecks the workspace.
