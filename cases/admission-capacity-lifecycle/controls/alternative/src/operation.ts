import type { CapacityHost, OperationReport, OperationSpec, OperationWork } from "./types.js";

interface Lease {
  unit: string;
  held: boolean;
}

interface Exit {
  outcome: OperationReport["outcome"];
  detail?: string;
}

export function runOperation(
  spec: OperationSpec,
  host: CapacityHost,
  work: OperationWork,
): OperationReport {
  const activated: string[] = [];
  const restored: string[] = [];
  const transferred: { unit: string; owner: string }[] = [];
  const lease: Lease = { unit: spec.unit, held: false };

  const acquire = (): void => {
    if (!lease.held && host.state(spec.unit) === "idle") {
      host.activate(spec.unit);
      activated.push(spec.unit);
      lease.held = true;
    }
  };

  const settle = (exit: Exit): OperationReport => {
    if (lease.held) {
      host.deactivate(spec.unit);
      restored.push(spec.unit);
      lease.held = false;
    }
    return {
      outcome: exit.outcome,
      activated,
      restored,
      transferred,
      outstanding: lease.held ? [spec.unit] : [],
      ...(exit.detail !== undefined ? { detail: exit.detail } : {}),
    };
  };

  let cursor = 0;
  while (cursor < spec.steps.length) {
    const step = spec.steps[cursor]!;
    cursor += 1;
    acquire();
    switch (step.type) {
      case "check": {
        const result = work.check(spec.id, step.name, spec.unit);
        if (result.kind === "refuse") return settle({ outcome: "refused", detail: result.reason });
        if (result.kind === "fault") return settle({ outcome: "faulted", detail: result.detail });
        break;
      }
      case "use": {
        if (!work.use(spec.id, step.name, spec.unit).ok) {
          return settle({ outcome: "faulted", detail: `use "${step.name}" failed` });
        }
        break;
      }
      case "handoff": {
        transferred.push({ unit: spec.unit, owner: step.owner });
        lease.held = false;
        break;
      }
      case "nested": {
        const inner = runOperation(step.op, host, work);
        if (inner.outcome !== "completed") {
          return settle({ outcome: inner.outcome, detail: inner.detail });
        }
        break;
      }
    }
  }
  return settle({ outcome: "completed" });
}
