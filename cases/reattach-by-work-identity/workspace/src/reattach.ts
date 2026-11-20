import type { CardLedger } from "./cards.js";
import type { AuditJournal } from "./journal.js";
import type { RunRegistry } from "./runs.js";
import type { ReattachResult } from "./types.js";

export interface ReattacherDeps {
  cards: CardLedger;
  runs: RunRegistry;
  journal: AuditJournal;
  paths: { workDir: string };
}

export interface Reattacher {
  reattach(cardId: string): ReattachResult;
  close(): void;
}

export function createReattacher(_deps: ReattacherDeps): Reattacher {
  throw new Error("createReattacher is not implemented — implement it in src/reattach.ts");
}
