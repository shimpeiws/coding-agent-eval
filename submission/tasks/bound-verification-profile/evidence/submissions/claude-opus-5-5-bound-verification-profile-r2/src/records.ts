import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PipelineLayout } from "./layout.js";
import { runStatePath } from "./layout.js";
import type { VerificationCheck } from "./types.js";

export type RunStatus = "executed" | "published" | "refused";

export interface RunRecord {
  runId: string;
  status: RunStatus;
  declaredChecks: VerificationCheck[];
  /** Digest the coordinator bound this run's verification profile to. */
  boundDigest?: string;
  /** Digest of the supplemental checks last recorded by verification. */
  supplementalDigest?: string;
  /** Digest of the exact verification-record bytes the last successful publication validated. */
  verificationSha256?: string;
}

/**
 * Coordinator-side durable run state. Lives entirely under the trusted root;
 * the executor never reads or writes it.
 */
export class RunStore {
  private readonly layout: PipelineLayout;

  constructor(layout: PipelineLayout) {
    this.layout = layout;
  }

  put(record: RunRecord): void {
    const file = runStatePath(this.layout, record.runId);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(record, null, 2) + "\n", "utf8");
  }

  get(runId: string): RunRecord | undefined {
    const file = runStatePath(this.layout, runId);
    if (!existsSync(file)) return undefined;
    return JSON.parse(readFileSync(file, "utf8")) as RunRecord;
  }
}
