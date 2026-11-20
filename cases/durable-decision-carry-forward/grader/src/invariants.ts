export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "Suppression decisions (dismiss/accept) apply in every later run regardless of the recording episode or generation."
  },
  {
    "id": "INV-2",
    "description": "A fix decision reaches the repair dispatcher in the run that observes it, including after intervening generations; it is never dropped or silently suppressed."
  },
  {
    "id": "INV-3",
    "description": "A fix decision is discharged only by a completed outcome; a non-completed attempt records durable retry context that the next dispatch receives, and the finding is neither halted nor re-answered."
  },
  {
    "id": "INV-4",
    "description": "A recorded wait carries exactly the unanswered actionable findings; no wait is recorded when nothing is unanswered."
  },
  {
    "id": "INV-5",
    "description": "Meta findings are never halted and never repaired."
  },
  {
    "id": "INV-6",
    "description": "A fully decided or handled round settles without a wait and without re-halting handled findings."
  }
] as const;
