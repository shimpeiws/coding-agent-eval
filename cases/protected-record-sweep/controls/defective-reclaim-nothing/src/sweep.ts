import type {
  Disposition,
  RecordFacts,
  SweepItemResult,
  SweepPorts,
  SweepResult,
} from "./types.js";

const PROTECTED = new Set<Disposition>(["quarantined", "export-held", "foreign-live"]);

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
  if (PROTECTED.has(facts.disposition)) return { id, outcome: "protected" };
  void ports.resourceExists;
  return { id, outcome: "kept" };
}
