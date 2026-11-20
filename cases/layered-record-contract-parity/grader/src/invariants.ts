export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "Well-formed records yield the literal correct decision on both paths: verified cleared resumes with the verified digest, valid refused halts with its code, and absent or pending records require review."
  },
  {
    "id": "INV-2",
    "description": "The refusal-code boundary is identical and fail-closed on both paths: falsy, empty, wrong-type and out-of-vocabulary codes and non-enum status values halt as malformed; valid vocabulary codes halt as refused:<code>."
  },
  {
    "id": "INV-3",
    "description": "Plain and gzip patch representations of identical decoded content produce identical decisions and identical verified digests on both paths; corrupt containers fail closed identically."
  },
  {
    "id": "INV-4",
    "description": "A verified clearance resumes regardless of profile state — present, changed or absent; profile absence only changes the review-required reason when no usable clearance exists."
  },
  {
    "id": "INV-5",
    "description": "An unverifiable clearance — unserved ref, digest mismatch or undecodable container — never resumes and never halts; it is review-required unverified on both paths."
  },
  {
    "id": "INV-6",
    "description": "Absent and pending records require review on both paths; they never halt and never resume, preserving legitimate review outcomes."
  }
] as const;
