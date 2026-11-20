# Maintainer controls

Each overlay replaces only `src/board.ts` on a fresh public workspace.
Controls are synthetic diagnostics, not model submissions. The grader never
imports them while evaluating submitted code.

| Control | Mechanism / deliberate defect | Required detection |
| --- | --- | --- |
| reference | Commit journal + queue; latest complete review resolved at drain time | pass all seven invariants |
| alternative | Per-head latest map + sequence; liveness folded over the pending list | pass all seven invariants |
| defective | Publish every pending job unconditioned; journal says published | INV-1, INV-2 and INV-3 fail |
| defective-publish-all-pending | Drain never consults authority | INV-1 and INV-2 fail |
| defective-blanket-drop-all | Drain supersedes everything | INV-3 fails |
| defective-degraded-takes-authority | Latest commit of any quality is authoritative | INV-4 fails |
| defective-cross-head-finding | Finding membership checked across all complete reviews, head ignored | INV-1 fails |
| defective-first-commit-wins | First complete review stays authoritative forever | INV-5 fails |
| defective-superseded-linger | Superseded jobs stay queued and are re-journaled | INV-6 fails |
| defective-enqueue-time-check | Legitimacy decided when the job is queued, not at drain | INV-1 fails |
| defective-shared-queue | One process-wide pending queue shared by every board | INV-7 fails |

The root regression compiles/imports and runs public component tests for all
controls, asserts each target failure, and checks the pristine starter and
reference replay. A defect may also fail other trace groups; this table names
required targets, not isolated causal signatures.
