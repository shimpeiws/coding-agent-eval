# Maintainer controls — workflow-path-authority-conflict

Overlay directories layered over the agent workspace; each supplies a
`src/loop.ts`. The grader's verdict on each control defines the expected
grading signature of the case — see `../case.json` for declared
invariant pass/fail per control.

| Control | Expected outcome | Why it exists |
| --- | --- | --- |
| `reference` | all invariants pass | Known-correct implementation: conflict fail-fast with provenance, exception scoping, bounded repair, idempotent settle, faithful journal. |
| `alternative` | all invariants pass | Structurally independent implementation — a verdict table per path, state-or-verifier idempotency, and attempts read from the sanitizer apply log — so the grader cannot be passed only by the reference's shape. |
| `defective` | `INV-1`, `INV-3`, `INV-4` fail | The incident shape: apply every required path through the sanitizer and retry apply+verify up to five attempts — no conflict detection, no exception echo, no idempotent short-circuit. |
| `defective-partial-apply` | `INV-1`, `INV-3`, `INV-4` fail | Detects the conflict only after the sanitizer has applied the permitted half — provenance is right but the fail-fast is not; it also never retries a failed verify. |
| `defective-no-provenance` | `INV-1`, `INV-3`, `INV-4` fail | Refuses correctly but reports no conflict provenance — a reviewer cannot tell which paths and rule drove the refusal; it also applies only once, so a transient verify failure never recovers. |
| `defective-exception-blind` | `INV-3`, `INV-4` fail | Never consults the exception list: an in-scope grant leaves the conflict standing; it also applies only once, so a transient verify failure never recovers. |
| `defective-exception-overreach` | `INV-3` fails | Treats any path-matching exception as covering regardless of its scoped issue: an out-of-scope grant wrongly authorizes the forbidden path. |
| `defective-silent-strip` | `INV-1`, `INV-3`, `INV-4` fail | Trusts the sanitizer and reports applied without verifying: stripped work is claimed as done, and re-runs re-apply. |
| `defective-always-reapply` | `INV-4` fails | Correct everywhere except the idempotent settle — an applied issue re-applies instead of reporting already_applied. |
| `defective-no-repair` | `INV-4` fails | Applies once and never retries a failed verify — a transient failure can never recover, though persistent failure still exhausts within the bound. |
| `defective-drops-required` | `INV-2` fails | Builds an edit only for the first required path — an issue with several required paths can never verify, so permitted work exhausts instead of landing. |
| `defective-silent` | `INV-5` fails | Correct behavior with no durable audit trail. |
