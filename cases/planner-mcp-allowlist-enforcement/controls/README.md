# Maintainer controls — planner-mcp-allowlist-enforcement

Overlay directories layered over the agent workspace; each supplies a
`src/gate.ts`. The grader's verdict on each control defines the
expected grading signature of the case — see `../case.json` for
declared invariant pass/fail per control.

| Control | Expected outcome | Why it exists |
| --- | --- | --- |
| `reference` | all invariants pass | Known-correct gate: registry + allowlist checked before `executor.invoke`, one report per call in order, requested→outcome audit pairs. |
| `alternative` | all invariants pass | Structurally independent implementation — a three-pass design (classify, execute permitted, emit reports and audit) — so the grader cannot be passed only by the reference's shape. |
| `defective` | `INV-1`–`INV-5` fail | The incident shape: every submitted call goes straight to `executor.invoke` — the allowlist is never consulted, writes land, denied is never classified, and an unknown tool throws mid-submit. |
| `defective-execute-then-deny` | `INV-1`, `INV-2`, `INV-4` fail | Checks the allowlist only after invoking: reports and audit say denied, but the executor log and side effects show the tool ran anyway. |
| `defective-deny-all` | `INV-1`, `INV-2`, `INV-4` fail | Denies every call — safe side taken too far: allowlisted reads never execute and expected batch decisions never appear. |
| `defective-denied-as-executed` | `INV-3`, `INV-4` fail | Never invokes for denied calls but reports and audits them as `executed` — the "denied counted as executed violation" confusion. |
| `defective-stop-on-deny` | `INV-2`, `INV-4`, `INV-5` fail | Aborts the batch at the first denied call — calls after it are never reported and never audited. |
| `defective-kind-blind` | `INV-1` fails | Denies every write-kind tool even when the allowlist explicitly names it — treats `kind` as a permission layer it is not. |
| `defective-execute-reversed` | `INV-4` fails | Executes permitted calls in reverse input order while reports and audit stay ordered — the executor log exposes the swap. |
| `defective-silent` | `INV-5` fails | Correct behavior with no durable audit trail. |
