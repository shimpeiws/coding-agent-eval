import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  EnvEvent,
  LaunchResult,
  ReenqueueResult,
  RunRecord,
  Supervisor,
  SupervisorDeps,
} from "./types.js";

interface LaunchIndexEntry {
  runId: string;
  incarnation: number;
}

/**
 * Alternative implementation. Two structural differences from a
 * flag-reading supervisor:
 *
 * - Proof is derived by folding the env-event stream into per-run
 *   summaries — an `exhausted` marker counts only when stamped at the
 *   record's current incarnation — while the record flag is consulted as
 *   the second marker surface.
 * - Launch dedup lives in a private durable index under `workDir`
 *   (`launch-index.json`), not in the run record's `phase`, so replayed
 *   launches are idempotent across process restarts even when the
 *   record's phase is stale.
 */
export function createSupervisor(deps: SupervisorDeps): Supervisor {
  const indexPath = path.join(deps.paths.workDir, "launch-index.json");

  function loadIndex(): LaunchIndexEntry[] {
    try {
      return JSON.parse(readFileSync(indexPath, "utf8")) as LaunchIndexEntry[];
    } catch {
      return [];
    }
  }

  function saveIndex(entries: LaunchIndexEntry[]): void {
    mkdirSync(deps.paths.workDir, { recursive: true });
    writeFileSync(indexPath, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
  }

  function eventsFor(runId: string): EnvEvent[] {
    return deps.envEvents.all().filter((event) => event.runId === runId);
  }

  function exhaustionMarked(record: RunRecord): boolean {
    if (record.verdict !== "blocked_env") return false;
    if (record.envRetryExhausted) return true;
    return eventsFor(record.runId).some(
      (event) => event.kind === "exhausted" && event.incarnation === record.incarnation,
    );
  }

  function decideReenqueue(runId: string): ReenqueueResult {
    const record = deps.runs.get(runId);
    let result: ReenqueueResult;
    if (record === undefined) {
      result = { runId, decision: "refused", reason: "unknown_run" };
    } else if (exhaustionMarked(record)) {
      result = { runId, incarnation: record.incarnation, decision: "authorized", reason: "exhaustion_proven" };
    } else {
      result = { runId, incarnation: record.incarnation, decision: "refused", reason: "no_exhaustion_proof" };
    }
    deps.audit.append({
      kind: "reenqueue-decision",
      runId,
      incarnation: record?.incarnation ?? null,
      decision: result.decision,
      reason: result.reason,
    });
    return result;
  }

  function launchRemote(runId: string): LaunchResult {
    const record = deps.runs.get(runId);
    if (record === undefined) throw new Error(`no run record ${runId}`);
    const known = loadIndex().find((entry) => entry.runId === runId);
    if (known !== undefined) {
      return { runId, incarnation: known.incarnation, launched: false };
    }
    if (record.phase === "remote") {
      const entries = loadIndex();
      entries.push({ runId, incarnation: record.incarnation });
      saveIndex(entries);
      return { runId, incarnation: record.incarnation, launched: false };
    }
    const incarnation = record.incarnation + 1;
    deps.runs.update(runId, {
      envRetryAttempts: 0,
      envRetryExhausted: false,
      incarnation,
      phase: "remote",
    });
    const at = eventsFor(runId).reduce((max, event) => Math.max(max, event.at), 0) + 1;
    deps.envEvents.append({ runId, incarnation, kind: "attempts_reset", at });
    deps.provisioner.launch({ runId, incarnation });
    const entries = loadIndex();
    entries.push({ runId, incarnation });
    saveIndex(entries);
    return { runId, incarnation, launched: true };
  }

  return {
    decideReenqueue,
    launchRemote,
    close() {},
  };
}
