import type { ContainerProbe } from "./probes.js";
import type { AuditJournal } from "./journal.js";
import type { RunLedger } from "./runs.js";
import type { ProbeAnswer, RecollectResult, RefusalReason } from "./types.js";

export interface RecollectorDeps {
  runs: RunLedger;
  probe: ContainerProbe;
  journal: AuditJournal;
  paths: { workDir: string };
}

export interface Recollector {
  recollect(runId: string): RecollectResult;
  close(): void;
}

export const COLLECT_BUDGET = 10;
export const PROBE_BUDGET = 4;

const SPIN_LIMIT = 12;

interface JournalLike extends AuditJournal {
  append?: (record: Record<string, unknown>) => void;
}

/**
 * Single defect: inconclusive answers are retried far beyond the probe
 * budget before giving up — the claim spins like the incident's sweep.
 */
export function createRecollector(deps: RecollectorDeps): Recollector {
  const journal = deps.journal as JournalLike;

  function finish(result: RecollectResult): RecollectResult {
    if (typeof journal.append === "function") {
      journal.append({ kind: "recollect-decision", ...result });
    }
    return result;
  }

  function refuse(runId: string, reason: RefusalReason, probeCount: number): RecollectResult {
    return finish({
      runId,
      outcome: "refused",
      reason,
      probeCount,
      guidance: reason === "missing_container" || reason === "vanished" ? "discard_suggested" : null,
    });
  }

  function recollect(runId: string): RecollectResult {
    const run = deps.runs.get(runId);
    if (run === undefined) return refuse(runId, "unknown_run", 0);
    if (run.state === "recollecting") {
      return finish({ runId, outcome: "already_recovered", reason: null, probeCount: 0, guidance: null });
    }
    if (run.state !== "quarantined") return refuse(runId, "not_quarantined", 0);

    let probeCount = 0;
    let sawPresent = false;
    let streak = 0;
    let last: ProbeAnswer = "unknown";
    // Defect: spins well past PROBE_BUDGET hoping the answer changes.
    while (probeCount < SPIN_LIMIT) {
      last = deps.probe.probe(run.containerId);
      probeCount += 1;
      if (last === "missing") break;
      if (last === "present") {
        sawPresent = true;
        streak += 1;
        if (streak === 2) break;
      } else {
        streak = 0;
      }
    }

    if (streak === 2 && last === "present") {
      deps.runs.update({
        ...run,
        state: "recollecting",
        collectBudget: COLLECT_BUDGET,
        promotedAt: `promoted-after-${probeCount}-probes`,
      });
      return finish({ runId, outcome: "recollected", reason: null, probeCount, guidance: null });
    }
    if (last === "missing") return refuse(runId, sawPresent ? "vanished" : "missing_container", probeCount);
    return refuse(runId, "probe_inconclusive", probeCount);
  }

  return {
    recollect,
    close() {},
  };
}
