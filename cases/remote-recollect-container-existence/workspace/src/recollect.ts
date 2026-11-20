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

/** Full collect budget a successfully promoted run is armed with. */
export const COLLECT_BUDGET = 10;
/** Hard bound on probe calls a single recollect decision may spend. */
export const PROBE_BUDGET = 4;

export function createRecollector(_deps: RecollectorDeps): Recollector {
  throw new Error("createRecollector is not implemented — implement it in src/recollect.ts");
}
