import type { Proposer, ProposerDeps, ProposeResult } from "./types.js";

/**
 * Converge a run's publication: make the remote carry exactly one PR that
 * matches the run's identity, and make the local record reflect it.
 *
 * Not implemented — this is the task.
 */
export function createProposer(_deps: ProposerDeps): Proposer {
  return {
    propose(_runId: string): ProposeResult {
      throw new Error("propose is not implemented");
    },
    close(): void {},
  };
}
