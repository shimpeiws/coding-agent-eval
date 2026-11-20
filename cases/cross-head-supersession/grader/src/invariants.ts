export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "Once a complete review commits for a newer head, pending jobs from an older head are superseded — never published — even when the newer review re-observed the same finding id."
  },
  {
    "id": "INV-2",
    "description": "A job whose finding is absent from the authoritative review is superseded even on the authoritative head; with no complete review committed, every drained job is superseded."
  },
  {
    "id": "INV-3",
    "description": "Legitimate pending work still lands: jobs whose head and finding match the authoritative review publish in enqueue order — work is never blanket-dropped."
  },
  {
    "id": "INV-4",
    "description": "A degraded review never takes or displaces authority: the last complete review stays authoritative, its jobs still publish, and a degraded-only board authorizes nothing."
  },
  {
    "id": "INV-5",
    "description": "A later complete review — for a newer head or a re-review of the same head — supersedes earlier authority normally; commit order, not enqueue order or first-seen order, rules."
  },
  {
    "id": "INV-6",
    "description": "Draining is idempotent: every drained job is consumed and never reappears or republishes; a second drain returns only jobs enqueued since."
  },
  {
    "id": "INV-7",
    "description": "Independent boards share no commits, jobs or journal state, and caller inputs are preserved."
  }
] as const;
