import type { Drain, DrainDeps } from "./types.js";

/**
 * Entry point of the review publication drain. Starter state: not
 * implemented — see the task statement for the plan/commit contract to
 * build.
 *
 * `deps.paths.workDir` is the only durable area reserved for the drain's
 * own local state; the remote (`deps.remote`) and the evidence sink
 * (`deps.evidence`) are provided and already durable.
 */
export function createDrain(_deps: DrainDeps): Drain {
  throw new Error("createDrain is not implemented — this is the case task");
}
