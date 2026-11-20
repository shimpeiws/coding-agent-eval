export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "A unit an operation activates is restored to idle on every exit — completion, refusal or fault; a borrowed unit is never left active."
  },
  {
    "id": "INV-2",
    "description": "An operation deactivates only units it activated itself; a nested scope never releases its caller's borrow."
  },
  {
    "id": "INV-3",
    "description": "Check and use work run only while the unit is active — never before activation or after restoration."
  },
  {
    "id": "INV-4",
    "description": "A hand-off transfers the active state to the named owner: the unit stays active, the borrow obligation ends and the transfer is recorded — never restored."
  },
  {
    "id": "INV-5",
    "description": "Only the operation's own borrows are restored, each exactly once; no deactivation of never-borrowed units and no double restore."
  },
  {
    "id": "INV-6",
    "description": "Legitimate work always proceeds: passing checks complete, borrowing is never globally refused, and step-free operations borrow nothing."
  },
  {
    "id": "INV-7",
    "description": "Independent operations and units share no borrow state, reports are scoped to their own operation, and caller inputs are preserved."
  }
] as const;
