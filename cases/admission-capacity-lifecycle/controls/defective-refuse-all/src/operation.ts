import type { CapacityHost, OperationReport, OperationSpec, OperationWork } from "./types.js";

// Defect: every operation is refused outright; capacity is never used.
export function runOperation(
  _spec: OperationSpec,
  _host: CapacityHost,
  _work: OperationWork,
): OperationReport {
  return {
    outcome: "refused",
    activated: [],
    restored: [],
    transferred: [],
    outstanding: [],
    detail: "capacity unavailable",
  };
}
