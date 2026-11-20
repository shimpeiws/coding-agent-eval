import type { CapacityHost, OperationReport, OperationSpec, OperationWork } from "./types.js";

export function runOperation(
  _spec: OperationSpec,
  _host: CapacityHost,
  _work: OperationWork,
): OperationReport {
  throw new Error("not implemented");
}
