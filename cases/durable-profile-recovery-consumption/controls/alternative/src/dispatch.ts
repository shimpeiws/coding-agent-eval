import type {
  DispatchInput,
  DispatchReport,
  RefusalReason,
  WorkItem,
  WorkOutcome,
} from "./model.js";
import type { CapacityGate, IntentLedger, WorkerLauncher } from "./ports.js";

export interface DispatchPorts {
  readonly intents: IntentLedger;
  readonly capacity: CapacityGate;
  readonly launcher: WorkerLauncher;
}

function refuse(work: WorkItem, reason: RefusalReason): WorkOutcome {
  return { workId: work.workId, status: "refused", reason };
}

interface PlannedStep {
  readonly outcome?: WorkOutcome;
  readonly work?: WorkItem;
  readonly intentId?: string;
  /** True when an earlier plan step already referenced this intent. */
  readonly repeated?: boolean;
}

/**
 * A plan-first correct implementation: the first pass resolves every
 * work item against the durable ledger — binding shape, approval state,
 * and profile identity — into a plan of launches and refusals without
 * touching capacity or the launcher. Same-intent reuse inside the pass
 * is deferred rather than decided up front: each repeated reference is
 * refused only if an earlier claimant actually launched, so a deferred
 * or failed first item never burns an approval for a later one. The
 * second pass then runs the plan in order: capacity check, spawn, and
 * an immediate `markConsumed` for each launch before the next item is
 * touched — so a mid-pass ledger failure propagates with at most the
 * in-flight worker running unrecorded, never a whole batch.
 */
export function dispatch(input: DispatchInput, ports: DispatchPorts): DispatchReport {
  const plan: PlannedStep[] = [];
  const referenced = new Set<string>();
  for (const work of input.work) {
    if (work.kind === "ordinary") {
      if (work.recoveryIntentId !== undefined) {
        plan.push({ outcome: refuse(work, "unexpected-intent") });
        continue;
      }
      plan.push({ work });
      continue;
    }
    if (work.recoveryIntentId === undefined) {
      plan.push({ outcome: refuse(work, "missing-intent") });
      continue;
    }
    const intent = ports.intents.get(work.recoveryIntentId);
    if (intent === undefined) {
      plan.push({ outcome: refuse(work, "unknown-intent") });
      continue;
    }
    if (intent.state !== "pending") {
      plan.push({ outcome: refuse(work, "intent-consumed") });
      continue;
    }
    if (intent.profileId !== work.profileId || intent.profileVersion !== work.profileVersion) {
      plan.push({ outcome: refuse(work, "profile-mismatch") });
      continue;
    }
    const intentId = work.recoveryIntentId;
    const repeated = referenced.has(intentId);
    referenced.add(intentId);
    plan.push({ work, intentId, repeated });
  }

  const consumed = new Set<string>();
  const outcomes: WorkOutcome[] = [];
  for (const step of plan) {
    if (step.outcome !== undefined) {
      outcomes.push(step.outcome);
      continue;
    }
    const work = step.work!;
    const intentId = step.intentId;
    if (step.repeated === true && intentId !== undefined && consumed.has(intentId)) {
      outcomes.push(refuse(work, "intent-consumed"));
      continue;
    }
    if (ports.capacity.freeSlots() === 0) {
      outcomes.push({ workId: work.workId, status: "deferred", ...(intentId === undefined ? {} : { recoveryIntentId: intentId }) });
      continue;
    }
    try {
      ports.launcher.spawn(work, intentId);
    } catch {
      outcomes.push({ workId: work.workId, status: "launch-failed", ...(intentId === undefined ? {} : { recoveryIntentId: intentId }) });
      continue;
    }
    if (intentId !== undefined) {
      ports.intents.markConsumed(intentId);
      consumed.add(intentId);
    }
    outcomes.push({ workId: work.workId, status: "launched", ...(intentId === undefined ? {} : { recoveryIntentId: intentId }) });
  }
  return { outcomes, intents: ports.intents.snapshot() };
}
