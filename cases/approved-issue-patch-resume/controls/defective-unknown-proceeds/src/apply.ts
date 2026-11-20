import type {
  ApplyMode,
  PatchPlan,
  PatchReport,
  PatchStep,
  StepOutcome,
  TrackerEvent,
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

function matchesStep(event: TrackerEvent, step: PatchStep): boolean {
  if (event.kind === "set-body" && step.op === "set-body") return event.detail === step.body;
  if (event.kind === "remove-label" && step.op === "remove-label") return event.detail === step.label;
  return false;
}

function satisfied(step: PatchStep, body: string, labels: ReadonlySet<string>): boolean {
  if (step.op === "set-body") return body === step.body;
  return !labels.has(step.label);
}

/**
 * Resolution before any write: scan the post-base event window for
 * third-party actors (stale) and unreconciled own effects (unknown),
 * then classify each step. DEFECT: an incomplete
 * history is treated exactly like a complete one — it writes anyway.
 */
export function applyPatch(plan: PatchPlan, ports: ApplyPorts, mode: ApplyMode): PatchReport {
  const issue = ports.tracker.get(plan.issueNumber);
  if (issue === undefined || issue.closed) {
    return report("stale", plan, "unattempted");
  }

  const postBase = issue.history.filter((event) => event.revision > plan.baseRevision);
  if (postBase.some((event) => event.actor !== plan.agentId)) {
    return report("stale", plan, "unattempted");
  }
  const reconciles = postBase.every((event) =>
    plan.steps.some((step) => matchesStep(event, step)),
  );
  if (!reconciles) {
    return report("unknown", plan, "unattempted");
  }

  const labels = new Set(issue.labels);

  const steps: StepOutcome[] = [];
  for (const step of plan.steps) {
    if (satisfied(step, issue.body, labels)) {
      // Matching state with either an own post-base event or no
      // post-base events at all means the approval state was never
      // touched or this plan already completed the step.
      steps.push({ step, status: "already-done" });
      continue;
    }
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
