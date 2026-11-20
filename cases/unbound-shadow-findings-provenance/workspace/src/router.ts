import type { Router, RouterDeps } from "./types.js";

/**
 * Entry point of the findings router. Starter state: not implemented —
 * see the task statement for the contract to build.
 *
 * `deps.paths.workDir` is the only durable area reserved for the router's
 * own local state; the PR catalog, run registry, converge dispatcher and
 * event log are provided and already durable.
 */
export function createRouter(_deps: RouterDeps): Router {
  throw new Error("createRouter is not implemented — this is the case task");
}
