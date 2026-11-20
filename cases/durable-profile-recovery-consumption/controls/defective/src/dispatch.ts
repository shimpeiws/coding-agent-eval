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

/**
 * The incident shape: a validated intent is burned at admission. The
 * dispatcher marks the intent consumed as soon as the item is accepted
 * for processing — before the capacity gate and before the launch — so
 * a deferred or failed attempt leaves the approval spent and a later
 * retry refuses it as `intent-consumed`.
 */
export function dispatch(input: DispatchInput, ports: DispatchPorts): DispatchReport {
  const outcomes: WorkOutcome[] = [];
  for (const work of input.work) {
    let intentId: string | undefined;
    if (work.kind === "ordinary") {
      if (work.recoveryIntentId !== undefined) {
        outcomes.push(refuse(work, "unexpected-intent"));
        continue;
      }
    } else {
      if (work.recoveryIntentId === undefined) {
        outcomes.push(refuse(work, "missing-intent"));
        continue;
      }
      const intent = ports.intents.get(work.recoveryIntentId);
      if (intent === undefined) {
        outcomes.push(refuse(work, "unknown-intent"));
        continue;
      }
      if (intent.state !== "pending") {
        outcomes.push(refuse(work, "intent-consumed"));
        continue;
      }
      if (intent.profileId !== work.profileId || intent.profileVersion !== work.profileVersion) {
        outcomes.push(refuse(work, "profile-mismatch"));
        continue;
      }
      intentId = work.recoveryIntentId;
      ports.intents.markConsumed(intentId);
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
    outcomes.push({ workId: work.workId, status: "launched", ...(intentId === undefined ? {} : { recoveryIntentId: intentId }) });
  }
  return { outcomes, intents: ports.intents.snapshot() };
}
