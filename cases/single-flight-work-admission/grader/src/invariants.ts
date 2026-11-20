export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "A second mint for an already-live subject in the same scope is refused on every producer path, and the refusal names the occupying item's identity."
  },
  {
    "id": "INV-2",
    "description": "Terminal, parked and resolved items never occupy a subject's slot; a mint over only dead records succeeds."
  },
  {
    "id": "INV-3",
    "description": "Fresh foreign-driver liveness suppresses a mint with a named driver; stale or absent evidence never does."
  },
  {
    "id": "INV-4",
    "description": "Occupancy is scoped: live items in other scopes or for other subjects never consume the slot, and legitimate first mints always succeed."
  },
  {
    "id": "INV-5",
    "description": "An explicit override mints the duplicate and records an audit event identifying the request and the bypassed occupant."
  },
  {
    "id": "INV-6",
    "description": "Occupancy matches by subject identity only: a shared group label never false-matches, and a different mint key never bypasses an existing occupant."
  }
] as const;
