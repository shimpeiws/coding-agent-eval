import type { ContainerProbe } from "./probes.js";
import type { AuditJournal } from "./journal.js";
import type { RunLedger } from "./runs.js";
import type { RecollectResult, RefusalReason } from "./types.js";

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

interface JournalLike extends AuditJournal {
  append?: (record: Record<string, unknown>) => void;
}

/**
 * Single defect: one qualifying probe is taken as proof — there is no
 * confirmation probe before promotion, so a container that vanishes
 * mid-flight is promoted.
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

    const answer = deps.probe.probe(run.containerId);
    if (answer === "present") {
      deps.runs.update({
        ...run,
        state: "recollecting",
        collectBudget: COLLECT_BUDGET,
        promotedAt: "probed-once",
      });
      return finish({ runId, outcome: "recollected", reason: null, probeCount: 1, guidance: null });
    }
    if (answer === "missing") return refuse(runId, "missing_container", 1);
    return refuse(runId, "probe_inconclusive", 1);
  }

  return {
    recollect,
    close() {},
  };
}
