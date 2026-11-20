export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "Protected dispositions (quarantined, export-held, foreign-live) survive every sweep untouched, even when cleanup criteria flags are also set."
  },
  {
    "id": "INV-2",
    "description": "Reclaimable records whose criterion is satisfied are reclaimed with a reason naming the satisfied criterion."
  },
  {
    "id": "INV-3",
    "description": "Live records and reclaimable dispositions with unsatisfied criteria are kept and produce no side effects."
  },
  {
    "id": "INV-4",
    "description": "A reclaim gated on a live precondition resource defers non-destructively when the resource is absent and proceeds only when it exists."
  },
  {
    "id": "INV-5",
    "description": "An item-level fault is recorded against that item only and never aborts processing of the remaining records."
  },
  {
    "id": "INV-6",
    "description": "Already-reclaimed records are never acted on again, and a sweep over a settled inventory performs no destructive or fault calls."
  }
] as const;
