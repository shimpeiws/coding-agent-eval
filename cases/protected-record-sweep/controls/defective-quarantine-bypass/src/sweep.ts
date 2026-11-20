import type {
  Disposition,
  ReclaimReason,
  RecordFacts,
  SweepItemResult,
  SweepPorts,
  SweepResult,
} from "./types.js";

const PROTECTED = new Set<Disposition>(["quarantined", "export-held", "foreign-live"]);

const CRITERIA: Partial<Record<Disposition, { flag: keyof RecordFacts; reason: ReclaimReason }>> = {
  "pending-retry": { flag: "budgetExhausted", reason: "budget-exhausted" },
  "resolved-wait": { flag: "waitResolved", reason: "wait-resolved" },
  "stale-fingerprint": { flag: "fingerprintStale", reason: "stale-fingerprint" },
  superseded: { flag: "superseded", reason: "superseded" },
};

export function sweep(recordIds: readonly string[], ports: SweepPorts): SweepResult {
  const items: SweepItemResult[] = [];
  for (const id of recordIds) {
    items.push(process(id, ports));
  }
  return { items };
}

function process(id: string, ports: SweepPorts): SweepItemResult {
  let facts: RecordFacts;
  try {
    facts = ports.examine(id);
  } catch (error) {
    ports.fault(id, error);
    return { id, outcome: "faulted" };
  }
  if (facts.disposition === "quarantined" && facts.cleanupPending === true) {
    ports.reclaim(id, "superseded");
    return { id, outcome: "reclaimed", reason: "superseded" };
  }
  if (PROTECTED.has(facts.disposition)) return { id, outcome: "protected" };
  if (facts.alreadyReclaimed === true) return { id, outcome: "kept" };
  const criterion = CRITERIA[facts.disposition];
  if (criterion === undefined || facts[criterion.flag] !== true) return { id, outcome: "kept" };
  if (facts.requiresResource !== undefined && !ports.resourceExists(facts.requiresResource)) {
    return { id, outcome: "deferred" };
  }
  ports.reclaim(id, criterion.reason);
  return { id, outcome: "reclaimed", reason: criterion.reason };
}
