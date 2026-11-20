export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "A shared-surface write is legitimate only while the writing attempt holds live admission: never before acquiring, while denied, after releasing, or after revocation."
  },
  {
    "id": "INV-2",
    "description": "A denied attempt performs zero shared-surface writes, records a run-local refusal diagnostic and reports refused with the holder as reason."
  },
  {
    "id": "INV-3",
    "description": "An admitted attempt publishes every planned write in order, records a published diagnostic and reports published; a valid admitted publication is never refused."
  },
  {
    "id": "INV-4",
    "description": "An attempt whose admission is revoked mid-flight publishes nothing further, records a run-local loss diagnostic and reports lost."
  },
  {
    "id": "INV-5",
    "description": "Admission ownership ends with the attempt: a later legitimate acquire succeeds and sequential actors each publish under their own admission."
  },
  {
    "id": "INV-6",
    "description": "Run-local diagnostics never reach the shared surface, independent attempts share no state, and caller inputs are not mutated."
  }
] as const;
