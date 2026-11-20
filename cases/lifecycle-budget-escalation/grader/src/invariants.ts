export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "A single lifecycle deadline owns time across preparation, retries and escalation; dispatch and success cannot outlive it."
  },
  {
    "id": "INV-2",
    "description": "An attempt deadline starts before preparation and is capped by the lifecycle deadline; preparation cannot renew it."
  },
  {
    "id": "INV-3",
    "description": "Tier admission reserves against the remaining lifecycle budget; retries do not reset money or spend unused reservations."
  },
  {
    "id": "INV-4",
    "description": "Only explicit receipts charge money, each id once across the lifecycle, including bills from timed-out dispatches."
  },
  {
    "id": "INV-5",
    "description": "Pre-dispatch failures consume elapsed time and an attempt but never infer a monetary charge."
  },
  {
    "id": "INV-6",
    "description": "Escalation, fatal outcomes, attempt limits, zero budgets and stop precedence follow the explicit public contract."
  },
  {
    "id": "INV-7",
    "description": "Independent lifecycle calls use only their injected clock, preserve inputs and do not share budgets or receipt ledgers."
  }
] as const;
