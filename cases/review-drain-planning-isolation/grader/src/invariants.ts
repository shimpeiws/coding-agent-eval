export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "A fault-free commit publishes every staged remote-bound job exactly once, writes its attempt evidence, settles it and reports complete; a repeated commit adds no effects."
  },
  {
    "id": "INV-2",
    "description": "A plan pass performs no remote publishes and consumes no attempt budget: remote state and every job's attempt count are identical before and after planning."
  },
  {
    "id": "INV-3",
    "description": "A plan pass never terminally settles a remote-bound job: jobs that still owe a remote publish stay open through planning, even under a stale key-matched marker or permanent refusal."
  },
  {
    "id": "INV-4",
    "description": "A remote-confirmed marker for the staged intent discharges the remote obligation without reposting: exactly one reconciliation record exists after commit, the remote holds one row, and the job settles."
  },
  {
    "id": "INV-5",
    "description": "A marker under the job's key whose intent differs does not discharge the remote obligation: commit publishes the staged intent exactly once and the remote ends holding both rows."
  },
  {
    "id": "INV-6",
    "description": "Obligations pending at close survive reopen and are discharged exactly once by a later commit — no duplicate publishes or evidence after restart."
  },
  {
    "id": "INV-7",
    "description": "The attempt budget is enforced by commit alone: a permanently refused job reaches stopped after at most maxAttempts commit-time publishes, stopped is terminal across later commits, and planning contributes zero attempts."
  }
] as const;
