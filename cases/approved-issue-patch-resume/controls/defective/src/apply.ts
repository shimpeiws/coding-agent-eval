import type {
  ApplyMode,
  PatchPlan,
  PatchReport,
  StepOutcome,
} from "./model.js";
import type { Tracker } from "./ports.js";

export interface ApplyPorts {
  readonly tracker: Tracker;
}

function report(status: PatchReport["status"], plan: PatchPlan, stepStatus: StepOutcome["status"]): PatchReport {
  return {
    status,
    steps: plan.steps.map((step) => ({ step, status: stepStatus })),
  };
}

/**
 * DEFECT (incident shape): restarts blindly — no staleness,
 * reconciliation, or own-effect recognition; every step is written.
 */
export function applyPatch(plan: PatchPlan, ports: ApplyPorts, mode: ApplyMode): PatchReport {
  const issue = ports.tracker.get(plan.issueNumber);
  if (issue === undefined || issue.closed) {
    return report("stale", plan, "unattempted");
  }

  const steps: StepOutcome[] = [];
  for (const step of plan.steps) {
    if (mode === "preview") {
      steps.push({ step, status: "done" });
      continue;
    }
    if (step.op === "set-body") {
      ports.tracker.setBody(plan.issueNumber, step.body, plan.agentId);
    } else {
      ports.tracker.removeLabel(plan.issueNumber, step.label, plan.agentId);
    }
    steps.push({ step, status: "done" });
  }
  return { status: mode === "preview" ? "preview" : "applied", steps };
}
