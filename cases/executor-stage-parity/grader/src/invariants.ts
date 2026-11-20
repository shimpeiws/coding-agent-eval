export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "Every input an executor declares is fetched and delivered to execute; an undeliverable input fails the run as an input failure without executing."
  },
  {
    "id": "INV-2",
    "description": "A success verdict requires every produced effect verified landed on the job's head; verification against another head does not count."
  },
  {
    "id": "INV-3",
    "description": "A required effect missing from produced effects, or a produced effect that cannot be verified, yields a failed verdict with an effect cause — never success."
  },
  {
    "id": "INV-4",
    "description": "A boundary record missing a required contract field (repository.canonical) is refused with a contract failure before execution."
  },
  {
    "id": "INV-5",
    "description": "Exactly one evidence export per run records the job, executor, verdict, per-effect head bindings, patch and attempt count — on success and failure alike."
  },
  {
    "id": "INV-6",
    "description": "The observable report is faithful: it names the executor, lists each produced effect with its verified head on success, and names the actual failing effect on failure."
  }
] as const;
