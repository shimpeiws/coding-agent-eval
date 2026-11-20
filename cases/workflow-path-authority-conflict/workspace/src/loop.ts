import type { IssueStore } from "./issues.js";
import type { AuditJournal } from "./journal.js";
import type { PolicyBook } from "./policy.js";
import type { PatchSanitizer } from "./sanitizer.js";
import type { LaneReport } from "./types.js";
import type { Verifier } from "./verifier.js";

export interface LaneRunnerDeps {
  issues: IssueStore;
  policy: PolicyBook;
  sanitizer: PatchSanitizer;
  verifier: Verifier;
  journal: AuditJournal;
  paths: { workDir: string };
}

export interface LaneRunner {
  execute(issueId: string): LaneReport;
  close(): void;
}

export function createLaneRunner(_deps: LaneRunnerDeps): LaneRunner {
  throw new Error("createLaneRunner is not implemented — implement it in src/loop.ts");
}
