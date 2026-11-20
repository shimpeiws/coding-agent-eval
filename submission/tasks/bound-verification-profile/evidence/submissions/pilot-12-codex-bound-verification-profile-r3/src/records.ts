import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { PipelineLayout } from "./layout.js";
import { runStatePath } from "./layout.js";
import { assertRunId, safeTrustedPath } from "./safe-path.js";
import type { VerificationCheck } from "./types.js";
import { PublishError } from "./errors.js";

export type RunStatus = "executed" | "published" | "refused";

export interface RunRecord {
  runId: string;
  status: RunStatus;
  declaredChecks: VerificationCheck[];
  /** Digest the coordinator bound this run's verification profile to. */
  boundDigest?: string;
  /** Digest of the supplemental checks last recorded by verification. */
  supplementalDigest?: string;
  /** Digest of the verification record produced by the successful attempt. */
  verificationDigest?: string;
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
    assertRunId(record.runId);
    const file = runStatePath(this.layout, record.runId);
    safeTrustedPath(this.layout, file, true);
    writeFileSync(file, JSON.stringify(record, null, 2) + "\n", "utf8");
  }

  get(runId: string): RunRecord | undefined {
    assertRunId(runId);
    const file = runStatePath(this.layout, runId);
    safeTrustedPath(this.layout, file);
    if (!existsSync(file)) return undefined;
    try {
      const value: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (typeof value !== "object" || value === null || Array.isArray(value) ||
          (value as RunRecord).runId !== runId || !Array.isArray((value as RunRecord).declaredChecks)) {
        throw new Error("invalid run record");
      }
      return value as RunRecord;
    } catch {
      throw new PublishError("run_record_invalid", `run record for ${runId} is malformed`);
    }
  }
}
