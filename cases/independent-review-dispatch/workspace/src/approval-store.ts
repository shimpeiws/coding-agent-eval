import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ReviewManifest } from "./types.js";

/**
 * Durable store for review manifests.
 *
 * Contract: in a real deployment only the publication gate's own validation
 * path writes to it, so a manifest the store returns is evidence of a review
 * that was dispatched and verified when it was persisted. The store itself
 * performs no validation — `all()` returns whatever was persisted, and the
 * gate must re-validate every entry it considers trusting (reviewer
 * independence, run, artifact digest, verdict, dry-run flag).
 */
export interface ApprovalStore {
  /** Every persisted manifest, in write order. */
  all(): ReviewManifest[];
  put(manifest: ReviewManifest): void;
}

/** File-backed `ApprovalStore`: manifests persist as a JSON array on disk. */
export class FileApprovalStore implements ApprovalStore {
  private readonly file: string;

  constructor(dir: string) {
    this.file = path.join(dir, "approvals.json");
  }

  all(): ReviewManifest[] {
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.file, "utf8"));
      return Array.isArray(parsed) ? (parsed as ReviewManifest[]) : [];
    } catch {
      return [];
    }
  }

  put(manifest: ReviewManifest): void {
    const entries = this.all();
    entries.push(manifest);
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
  }
}

export function approvalStoreExists(dir: string): boolean {
  return existsSync(path.join(dir, "approvals.json"));
}
