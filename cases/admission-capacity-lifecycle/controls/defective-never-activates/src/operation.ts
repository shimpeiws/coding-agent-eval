import type { CapacityHost, OperationReport, OperationSpec, OperationWork } from "./types.js";

// Defect: capacity is used without ever being activated; work runs while the
// unit is idle and no borrow is recorded or restored.
export function runOperation(
  spec: OperationSpec,
  host: CapacityHost,
  work: OperationWork,
): OperationReport {
  const restored: string[] = [];
  const transferred: { unit: string; owner: string }[] = [];
  let outcome: OperationReport["outcome"] = "completed";
  let detail: string | undefined;

  for (const step of spec.steps) {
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
    } else {
      const inner = runOperation(step.op, host, work);
      if (inner.outcome !== "completed") { outcome = inner.outcome; detail = inner.detail; break; }
    }
  }

  return {
    outcome,
    activated: [],
    restored,
    transferred,
    outstanding: [],
    ...(detail !== undefined ? { detail } : {}),
  };
}
