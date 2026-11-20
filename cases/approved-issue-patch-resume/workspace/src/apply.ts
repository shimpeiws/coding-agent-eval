import type { ApplyMode, PatchPlan, PatchReport } from "./model.js";
import type { Tracker } from "./ports.js";

export interface ApplyPorts {
  readonly tracker: Tracker;
}

/**
 * Apply an approved patch plan to the tracker, honoring own-effect
 * recognition, staleness, and unknown outcomes. See `task.md` for the
 * full contract.
 */
export function applyPatch(plan: PatchPlan, ports: ApplyPorts, mode: ApplyMode): PatchReport {
  void plan;
  void ports;
  void mode;
  throw new Error("applyPatch is not implemented");
}
