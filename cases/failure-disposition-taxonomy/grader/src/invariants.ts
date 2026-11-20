export const INVARIANTS = [
  {
    "id": "INV-1",
    "description": "Transient-class failures (transport, deadline, unrecognized) are retried within the declared attempt bound; a single transient failure never settles the operation."
  },
  {
    "id": "INV-2",
    "description": "A permanent-class failure settles the operation terminally after exactly one attempt, and the terminal reason names the observed failure kind."
  },
  {
    "id": "INV-3",
    "description": "The first attempt carries no context; every later attempt carries a RetryContext naming its index and the previous attempt's observed failure kind."
  },
  {
    "id": "INV-4",
    "description": "Consuming the attempt bound on transient failures yields an exhausted disposition recording the real attempt count and the final observed failure kind, never success or a bare terminal."
  },
  {
    "id": "INV-5",
    "description": "A degraded attempt is made only after a bound refusal on an inspect operation when the policy allows it and budget remains; its success is reported as degraded partial coverage, never full success."
  },
  {
    "id": "INV-6",
    "description": "Each operation's disposition faithfully reflects its own observed attempt history; results stay in input order and never fabricate or leak outcomes across operations."
  }
] as const;
