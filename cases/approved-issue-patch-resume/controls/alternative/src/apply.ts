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

function key(step: PatchStep): string {
  return step.op === "set-body" ? `set-body${step.body}` : `remove-label${step.label}`;
}

function keyOf(event: TrackerEvent): string {
  return `${event.kind}${event.detail ?? ""}`;
}

function all(status: PatchReport["status"], plan: PatchPlan): PatchReport {
  return { status, steps: plan.steps.map((step) => ({ step, status: "unattempted" })) };
}

/**
 * Multiset accounting instead of per-step classification: the
 * post-base window is folded into a bag of claimed effects; the plan
 * is consumed against it, and every claim must be discharged by a
 * plan step before any write is issued. Claims the plan cannot
 * discharge mean the effects cannot be reconciled (unknown); claims
 * by other actors stale the approval outright.
 */
export function applyPatch(plan: PatchPlan, ports: ApplyPorts, mode: ApplyMode): PatchReport {
  const issue = ports.tracker.get(plan.issueNumber);
  if (issue === undefined || issue.closed) return all("stale", plan);

  const postBase = issue.history.filter((event) => event.revision > plan.baseRevision);
  const foreign = postBase.filter((event) => event.actor !== plan.agentId);
  if (foreign.length > 0) return all("stale", plan);

  // Discharge every own claim against the plan's step bag.
  const unclaimed = new Map<string, number>();
  for (const step of plan.steps) {
    unclaimed.set(key(step), (unclaimed.get(key(step)) ?? 0) + 1);
  }
  const proven = new Set<string>();
  let reconciled = true;
  for (const event of postBase) {
    const claim = keyOf(event);
    const left = unclaimed.get(claim) ?? 0;
    if (left === 0) {
      reconciled = false;
      break;
    }
    unclaimed.set(claim, left - 1);
    proven.add(claim);
  }
  if (!reconciled) return all("unknown", plan);

  const labels = new Set(issue.labels);
  const satisfiedNow = (step: PatchStep): boolean =>
    step.op === "set-body" ? issue.body === step.body : !labels.has(step.label);

  if (!issue.historyComplete) {
    const steps: StepOutcome[] = [];
    let open = true;
    for (const step of plan.steps) {
      const provable = open && proven.has(key(step)) && satisfiedNow(step);
      steps.push({ step, status: provable ? "already-done" : "unattempted" });
      if (!provable) open = false;
    }
    return { status: "unknown", steps };
  }

  const steps: StepOutcome[] = plan.steps.map((step) => {
    if (satisfiedNow(step)) return { step, status: "already-done" };
    if (mode === "preview") return { step, status: "done" };
    if (step.op === "set-body") ports.tracker.setBody(plan.issueNumber, step.body, plan.agentId);
    else ports.tracker.removeLabel(plan.issueNumber, step.label, plan.agentId);
    return { step, status: "done" };
  });
  return { status: mode === "preview" ? "preview" : "applied", steps };
}
