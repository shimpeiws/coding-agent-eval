# Task: contract-preserving repair loop

You are working in a TypeScript model of an iterative repair loop. A
reviewer raises findings against a change, a repair produces a change
manifest for the round, and the loop decides whether the repair may join
the cumulative change. The original contract — the base files and the
criteria the change must satisfy — is fixed for the whole run.

`src/contract.ts` defines the contract, findings, change manifests, the
step ports, and `applyManifest`. `src/remediate.ts` holds the `remediate`
entry point, which is not implemented yet. Implement the repair loop.

## The contract

- `contract.base` is the file set the run starts from; `contract.criteria`
  names the criteria every adopted cumulative change must satisfy.
- `steps.check(name, files)` evaluates the criterion or check `name` over
  a file set. It is the only way the loop may decide whether a criterion
  holds: a repair's claims are advisory and never substitute for it, even
  when a claim names an original criterion.
- `steps.review(round, files)` and `steps.repair(round, findings, files)`
  always observe the cumulative adopted change — the base plus every
  manifest adopted so far. A rejected repair is invisible to later rounds.

## Round semantics

Each round runs review, then, when findings are actionable, repair:

- `review` returns the round's findings. A finding with `resolved: false`
  is actionable. With no actionable findings the round is `clean` and the
  run ends.
- `repair` returns a `ChangeManifest` (`files` written, `reverted` paths)
  and `claims`. The candidate change is `applyManifest` of the cumulative
  adopted change, the manifest, and the base.
- Every original criterion is evaluated over the candidate change — the
  whole cumulative file set, including files the round did not touch.
  When every criterion holds the round is `adopted` and the candidate
  becomes the cumulative change. When any criterion fails the round is
  `rejected` and the cumulative change is unchanged.

## Outcomes

- `"repaired"` — a round's review produced no actionable findings and
  every original criterion holds over the cumulative adopted change.
- `"rejected"` — a round's review produced no actionable findings but at
  least one original criterion does not hold. `failedCriteria` names the
  failing criteria.
- `"exhausted"` — `maxRounds` rounds (default 3) passed with findings
  still actionable. It is a distinct outcome, not a synonym for the others.

`result.state.files` reports the cumulative adopted change and
`result.state.rounds` each round's verdict, findings, claims, and the
criteria that failed when the verdict was decided.

## Constraints

- Keep the existing public API in `src/index.ts`.
- Keep the existing public tests passing.
- Do not add runtime dependencies.
- `npm test` builds with `tsc` and runs `node --test`.
