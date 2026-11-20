export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "Successful exports preserve every original machine byte and never mutate the source."
  },
  {
    "id": "INV-2",
    "description": "The exported lowercase SHA-256 equals the trusted original digest and the digest of the emitted machine bytes."
  },
  {
    "id": "INV-3",
    "description": "Audit decoding, line-ending policy and ordered literal redactions affect only the audit text."
  },
  {
    "id": "INV-4",
    "description": "Missing, unavailable or throwing sources refuse without returning a machine artifact or audit substitute."
  },
  {
    "id": "INV-5",
    "description": "A source whose bytes do not match the trusted original identity refuses rather than reidentifying transformed or corrupt data."
  },
  {
    "id": "INV-6",
    "description": "Results own their machine byte snapshots and exports remain independent across calls, identities and display options."
  }
] as const;
