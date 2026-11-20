import type { Supervisor, SupervisorDeps } from "./types.js";

/**
 * Entry point of the re-enqueue supervisor. Starter state: not
 * implemented — see the task statement for the contract to build.
 *
 * `deps.paths.workDir` is the only durable area reserved for the
 * supervisor's own local state; the run ledger, env event log, audit log
 * and provisioner are provided and already durable.
 */
export function createSupervisor(_deps: SupervisorDeps): Supervisor {
  throw new Error("createSupervisor is not implemented — this is the case task");
}
