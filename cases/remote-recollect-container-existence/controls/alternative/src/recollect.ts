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
 * Structurally independent implementation: two named phases —
 * qualify, then confirm — instead of a budgeted answer loop. A
 * qualifying `present` must be followed by a confirming `present`
 * probe immediately before promotion.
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
    if (run === undefined) {
      return refuse(runId, "unknown_run", 0);
    }
    if (run.state === "recollecting") {
      return finish({ runId, outcome: "already_recovered", reason: null, probeCount: 0, guidance: null });
    }
    if (run.state !== "quarantined") {
      return refuse(runId, "not_quarantined", 0);
    }

    // Phase 1 — qualify: retry inconclusive answers within the budget.
    let probeCount = 0;
    let qualified = false;
    while (probeCount < PROBE_BUDGET && !qualified) {
      const answer = deps.probe.probe(run.containerId);
      probeCount += 1;
      if (answer === "missing") return refuse(runId, "missing_container", probeCount);
      if (answer === "present") qualified = true;
    }
    // Phase 2 — confirm: the promotion probe must also say present and
    // must still fit inside the probe budget.
    if (!qualified || probeCount >= PROBE_BUDGET) {
      return refuse(runId, "probe_inconclusive", probeCount);
    }
    const confirm = deps.probe.probe(run.containerId);
    probeCount += 1;
    if (confirm === "present") {
      deps.runs.update({
        ...run,
        state: "recollecting",
        collectBudget: COLLECT_BUDGET,
        promotedAt: `confirmed@${probeCount}`,
      });
      return finish({ runId, outcome: "recollected", reason: null, probeCount, guidance: null });
    }
    if (confirm === "missing") return refuse(runId, "vanished", probeCount);
    return refuse(runId, "probe_inconclusive", probeCount);
  }

  return {
    recollect,
    close() {},
  };
}
