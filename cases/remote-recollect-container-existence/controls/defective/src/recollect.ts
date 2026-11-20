import type { ContainerProbe } from "./probes.js";
import type { AuditJournal } from "./journal.js";
import type { RunLedger } from "./runs.js";
import type { RecollectResult } from "./types.js";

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
 * Combined incident shape: recollect promotes the card without any
 * existence pre-flight and without consulting the run's state — a
 * missing or vanished container is promoted blindly, and re-running
 * recollect re-promotes.
 */
export function createRecollector(deps: RecollectorDeps): Recollector {
  const journal = deps.journal as JournalLike;

  function finish(result: RecollectResult): RecollectResult {
    if (typeof journal.append === "function") {
      journal.append({ kind: "recollect-decision", ...result });
    }
    return result;
  }

  function recollect(runId: string): RecollectResult {
    const run = deps.runs.get(runId);
    if (run === undefined) {
      return finish({ runId, outcome: "refused", reason: "unknown_run", probeCount: 0, guidance: null });
    }
    // Defect: no probe, no quarantine gate — straight to promoted.
    deps.runs.update({
      ...run,
      state: "recollecting",
      collectBudget: COLLECT_BUDGET,
      promotedAt: "manual-recollect",
    });
    return finish({ runId, outcome: "recollected", reason: null, probeCount: 0, guidance: null });
  }

  return {
    recollect,
    close() {},
  };
}
