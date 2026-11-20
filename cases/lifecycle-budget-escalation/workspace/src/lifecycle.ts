import type { Clock, Executor, LifecycleReport, Policy } from "./types.js";
export function runLifecycle(_policy: Policy, _clock: Clock, _executor: Executor): LifecycleReport {
  throw new Error("not implemented");
}
