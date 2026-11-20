import type { LaneSupervisor, SupervisorDeps } from "./types.js";

/**
 * Task entry point. Implement the supervisor contract described in
 * `task.md`: producer containment at the ownership/capability boundary,
 * boundary-checked claims, and evidence-gated, journaled recovery of
 * misdecomposed cards.
 */
export function createLaneSupervisor(_deps: SupervisorDeps): LaneSupervisor {
  void _deps;
  throw new Error("createLaneSupervisor is not implemented — implement it in src/supervisor.ts");
}
