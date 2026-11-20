import type { DispatchInput, DispatchReport } from "./model.js";
import type { CapacityGate, IntentLedger, WorkerLauncher } from "./ports.js";

/** The injected dependencies a dispatch attempt runs against. */
export interface DispatchPorts {
  readonly intents: IntentLedger;
  readonly capacity: CapacityGate;
  readonly launcher: WorkerLauncher;
}

/**
 * Attempt to launch each work item in `input`, in order.
 *
 * Not implemented — see `task.md` for the dispatch contract: approval
 * binding, the exact consumption event, deferral, refusal reasons, and
 * launch-failure handling.
 */
export function dispatch(_input: DispatchInput, _ports: DispatchPorts): DispatchReport {
  throw new Error("dispatch is not implemented");
}
