import type { Outbox, OutboxDeps } from "./types.js";

/**
 * Entry point of the durable publication outbox. Starter state: not
 * implemented — see the task statement for the contract to build.
 *
 * `deps.paths.workDir` is the only durable area reserved for the outbox's
 * own local state; the remote (`deps.remote`) and the evidence sink
 * (`deps.evidence`) are provided and already durable.
 */
export function createOutbox(_deps: OutboxDeps): Outbox {
  throw new Error("createOutbox is not implemented — this is the case task");
}
