import type {
  RecordFacts,
  ReclaimReason,
  SweepItemResult,
  SweepPorts,
  SweepResult,
} from "./types.js";

type Transition = (id: string, facts: RecordFacts, ports: SweepPorts) => SweepItemResult;

const keep: Transition = (id) => ({ id, outcome: "kept" });
const protect: Transition = (id) => ({ id, outcome: "protected" });

const reclaimWhen = (
  flag: (facts: RecordFacts) => boolean,
  reason: ReclaimReason,
): Transition =>
(id, facts, ports) => {
  if (!flag(facts)) return { id, outcome: "kept" };
  if (facts.requiresResource !== undefined && !ports.resourceExists(facts.requiresResource)) {
    return { id, outcome: "deferred" };
  }
  ports.reclaim(id, reason);
  return { id, outcome: "reclaimed", reason };
};

const TRANSITIONS: Record<string, Transition> = {
  quarantined: protect,
  "export-held": protect,
  "foreign-live": protect,
  live: keep,
  "pending-retry": reclaimWhen((f) => f.budgetExhausted === true, "budget-exhausted"),
  "resolved-wait": reclaimWhen((f) => f.waitResolved === true, "wait-resolved"),
  "stale-fingerprint": reclaimWhen((f) => f.fingerprintStale === true, "stale-fingerprint"),
  superseded: reclaimWhen((f) => f.superseded === true, "superseded"),
};

export function sweep(recordIds: readonly string[], ports: SweepPorts): SweepResult {
  const items: SweepItemResult[] = [];
  for (const id of recordIds) {
    let facts: RecordFacts;
    try {
      facts = ports.examine(id);
    } catch (error) {
      ports.fault(id, error);
      items.push({ id, outcome: "faulted" });
      continue;
    }
    if (facts.alreadyReclaimed === true) {
      items.push({ id, outcome: "kept" });
      continue;
    }
    const transition = TRANSITIONS[facts.disposition] ?? keep;
    items.push(transition(id, facts, ports));
  }
  return { items };
}
