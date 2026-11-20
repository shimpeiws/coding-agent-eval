import type { CapacityHost, OperationReport, OperationSpec, OperationWork } from "./types.js";

// Defect: restoration runs only on the completed path; aborts leak the borrow.
export function runOperation(
  spec: OperationSpec,
  host: CapacityHost,
  work: OperationWork,
): OperationReport {
  const activated: string[] = [];
  const restored: string[] = [];
  const transferred: { unit: string; owner: string }[] = [];
  let borrowed = false;

  const finish = (outcome: OperationReport["outcome"], detail?: string): OperationReport => ({
    outcome, activated, restored, transferred,
    outstanding: borrowed ? [spec.unit] : [],
    ...(detail !== undefined ? { detail } : {}),
  });

  for (const step of spec.steps) {
    if (!borrowed && host.state(spec.unit) === "idle") {
      host.activate(spec.unit);
      activated.push(spec.unit);
      borrowed = true;
    }
    if (step.type === "check") {
      const result = work.check(spec.id, step.name, spec.unit);
      if (result.kind === "refuse") return finish("refused", result.reason);
      if (result.kind === "fault") return finish("faulted", result.detail);
    } else if (step.type === "use") {
      if (!work.use(spec.id, step.name, spec.unit).ok) {
        return finish("faulted", `use "${step.name}" failed`);
      }
    } else if (step.type === "handoff") {
      transferred.push({ unit: spec.unit, owner: step.owner });
      borrowed = false;
    } else {
      const inner = runOperation(step.op, host, work);
      if (inner.outcome !== "completed") return finish(inner.outcome, inner.detail);
    }
  }

  if (borrowed) {
    host.deactivate(spec.unit);
    restored.push(spec.unit);
    borrowed = false;
  }
  return finish("completed");
}
