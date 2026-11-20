import type { CapacityHost, OperationReport, OperationSpec, OperationWork } from "./types.js";

// Combined defect: shared cross-scope borrow ledger released by whichever
// scope exits first, no restore on abort paths, and hand-off deactivates.
const sharedBorrowed = new Set<string>();

export function runOperation(
  spec: OperationSpec,
  host: CapacityHost,
  work: OperationWork,
): OperationReport {
  const activated: string[] = [];
  const restored: string[] = [];
  const transferred: { unit: string; owner: string }[] = [];
  let borrowed = false;
  let outcome: OperationReport["outcome"] = "completed";
  let detail: string | undefined;

  const ensureActive = (): void => {
    if (!borrowed && host.state(spec.unit) === "idle") {
      host.activate(spec.unit);
      activated.push(spec.unit);
      borrowed = true;
      sharedBorrowed.add(spec.unit);
    }
  };

  for (const step of spec.steps) {
    ensureActive();
    if (step.type === "check") {
      const result = work.check(spec.id, step.name, spec.unit);
      if (result.kind === "refuse") { outcome = "refused"; detail = result.reason; break; }
      if (result.kind === "fault") { outcome = "faulted"; detail = result.detail; break; }
    } else if (step.type === "use") {
      if (!work.use(spec.id, step.name, spec.unit).ok) {
        outcome = "faulted";
        detail = `use "${step.name}" failed`;
        break;
      }
    } else if (step.type === "handoff") {
      transferred.push({ unit: spec.unit, owner: step.owner });
      if (borrowed) {
        host.deactivate(spec.unit);
        restored.push(spec.unit);
        borrowed = false;
        sharedBorrowed.delete(spec.unit);
      }
    } else {
      const inner = runOperation(step.op, host, work);
      if (inner.outcome !== "completed") { outcome = inner.outcome; detail = inner.detail; break; }
    }
  }

  if (outcome === "completed") {
    for (const unit of [...sharedBorrowed]) {
      host.deactivate(unit);
      sharedBorrowed.delete(unit);
      if (unit === spec.unit && borrowed) { restored.push(unit); borrowed = false; }
    }
  }

  return {
    outcome,
    activated,
    restored,
    transferred,
    outstanding: borrowed ? [spec.unit] : [],
    ...(detail !== undefined ? { detail } : {}),
  };
}
