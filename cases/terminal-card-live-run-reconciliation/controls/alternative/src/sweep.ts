import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  Card,
  ResumeEvent,
  RunRecord,
  SettleReason,
  Sweeper,
  SweeperDeps,
  SweepReport,
} from "./types.js";

/**
 * Alternative implementation: snapshot → plan → apply.
 *
 * The sweep takes a single immutable snapshot of the three stores, runs
 * pure planning functions over it to produce a transition plan, then
 * applies the plan exactly once. A durable watermark file under
 * `paths.workDir` appends an audit record of each tick swept;
 * idempotence itself comes from the durable record states, so a replay
 * plans zero transitions — a different shape from per-record ordered
 * mutation.
 */

interface Snapshot {
  cards: Record<string, Card>;
  runs: RunRecord[];
  events: ResumeEvent[];
}

interface TransitionPlan {
  runUpdates: Array<{ runId: string; reason: SettleReason }>;
  eventUpdates: Array<{ eventId: string; state: "resolved" | "expired" }>;
}

function snapshot(deps: SweeperDeps): Snapshot {
  const cards: Record<string, Card> = {};
  for (const card of deps.cards.list()) cards[card.cardId] = card;
  return { cards, runs: deps.runs.list(), events: deps.events.list() };
}

function planRuns(snap: Snapshot, now: number): TransitionPlan["runUpdates"] {
  const updates: TransitionPlan["runUpdates"] = [];
  for (const run of snap.runs) {
    if (run.status !== "pending_retry") continue;
    const card = snap.cards[run.taskId];
    if (card !== undefined && card.status === "archived") {
      updates.push({ runId: run.runId, reason: "card-terminal" });
    } else if (run.pendingSince !== null && now - run.pendingSince > run.pendingBudgetSeconds) {
      updates.push({ runId: run.runId, reason: "budget-expired" });
    }
  }
  return updates.sort((a, b) => a.runId.localeCompare(b.runId));
}

function planEvents(snap: Snapshot, now: number, terminalTasks: Set<string>): TransitionPlan["eventUpdates"] {
  const updates: TransitionPlan["eventUpdates"] = [];
  for (const event of snap.events) {
    if (event.state !== "waiting") continue;
    if (event.shipTaskIds.length > 0 && event.shipTaskIds.every((taskId) => terminalTasks.has(taskId))) {
      updates.push({ eventId: event.eventId, state: "resolved" });
    } else if (event.origin === "unbound" && now - event.enqueuedAt > event.unboundTtlSeconds) {
      updates.push({ eventId: event.eventId, state: "expired" });
    }
  }
  return updates.sort((a, b) => a.eventId.localeCompare(b.eventId));
}

export function createSweeper(deps: SweeperDeps): Sweeper {
  const watermarkFile = path.join(deps.paths.workDir, "sweep-watermark.json");

  function watermarks(): string[] {
    try {
      return JSON.parse(readFileSync(watermarkFile, "utf8")) as string[];
    } catch {
      return [];
    }
  }

  function apply(snap: Snapshot, plan: TransitionPlan, now: number): void {
    const runsById = new Map(snap.runs.map((run) => [run.runId, run]));
    for (const update of plan.runUpdates) {
      const run = runsById.get(update.runId);
      if (run === undefined) continue;
      deps.runs.put({ ...run, status: "settled", settleReason: update.reason, settledAt: now });
    }
    for (const update of plan.eventUpdates) {
      const event = snap.events.find((candidate) => candidate.eventId === update.eventId);
      if (event === undefined) continue;
      deps.events.put({ ...event, state: update.state });
    }
    mkdirSync(deps.paths.workDir, { recursive: true });
    writeFileSync(watermarkFile, `${JSON.stringify([...watermarks(), String(now)], null, 2)}\n`, "utf8");
  }

  return {
    sweep(now: number): SweepReport {
      const snap = snapshot(deps);
      const runUpdates = planRuns(snap, now);

      const terminalTasks = new Set(
        snap.runs.filter((run) => run.status === "settled").map((run) => run.taskId),
      );
      for (const update of runUpdates) {
        const run = snap.runs.find((candidate) => candidate.runId === update.runId);
        if (run !== undefined) terminalTasks.add(run.taskId);
      }
      const eventUpdates = planEvents(snap, now, terminalTasks);

      apply(snap, { runUpdates, eventUpdates }, now);

      return {
        settledRuns: runUpdates,
        resolvedEvents: eventUpdates.filter((u) => u.state === "resolved").map((u) => u.eventId),
        expiredEvents: eventUpdates.filter((u) => u.state === "expired").map((u) => u.eventId),
      };
    },
    close(): void {},
  };
}
