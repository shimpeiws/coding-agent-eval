import type { CapacityHost, OperationReport, OperationSpec, OperationWork } from "./types.js";

// Defect: the borrow is released before `use` work runs against the unit.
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
    }
  };

  for (const step of spec.steps) {
    if (step.type !== "use") ensureActive();
    if (step.type === "check") {
      const result = work.check(spec.id, step.name, spec.unit);
      if (result.kind === "refuse") { outcome = "refused"; detail = result.reason; break; }
      if (result.kind === "fault") { outcome = "faulted"; detail = result.detail; break; }
    } else if (step.type === "use") {
      if (borrowed) {
        host.deactivate(spec.unit);
        restored.push(spec.unit);
        borrowed = false;
      }
      if (!work.use(spec.id, step.name, spec.unit).ok) {
        outcome = "faulted";
        detail = `use "${step.name}" failed`;
        break;
      }
    } else if (step.type === "handoff") {
      transferred.push({ unit: spec.unit, owner: step.owner });
      borrowed = false;
    } else {
      const inner = runOperation(step.op, host, work);
      if (inner.outcome !== "completed") { outcome = inner.outcome; detail = inner.detail; break; }
    }
  }

  if (borrowed) {
    host.deactivate(spec.unit);
    restored.push(spec.unit);
    borrowed = false;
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
