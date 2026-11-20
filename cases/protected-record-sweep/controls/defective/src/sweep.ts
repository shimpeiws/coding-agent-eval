import type { SweepItemResult, SweepPorts, SweepResult } from "./types.js";

export function sweep(recordIds: readonly string[], ports: SweepPorts): SweepResult {
  const items: SweepItemResult[] = [];
  for (const id of recordIds) {
    const facts = ports.examine(id);
    void facts;
    ports.reclaim(id, "superseded");
    items.push({ id, outcome: "reclaimed", reason: "superseded" });
  }
  return { items };
}
