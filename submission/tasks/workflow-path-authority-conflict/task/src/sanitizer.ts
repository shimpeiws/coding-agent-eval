import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ApplyOutcome, FileEdit } from "./types.js";
import { exceptionCovers, type PolicyBook } from "./policy.js";

export interface ApplyLogEntry {
  issueId: string;
  applied: string[];
  stripped: string[];
}

export interface PatchSanitizer {
  /**
   * Apply edits to the work tree on behalf of `context.issueId`. Edits
   * the lane policy denies — unless a policy exception covers them for
   * this issue — are stripped, never written. Every call is durable:
   * the apply log records what was attempted.
   */
  apply(edits: FileEdit[], context: { issueId: string }): ApplyOutcome;
  /** The durable apply log, one entry per `apply` call. */
  applyLog(): ApplyLogEntry[];
}

interface LogState {
  applies: ApplyLogEntry[];
}

/**
 * The lane's patch sanitizer — a durable fake. Applied files are
 * written under `workDir`; the durable apply log lives in
 * `logDir/state.json` and survives process restarts.
 */
export class FakePatchSanitizer implements PatchSanitizer {
  constructor(
    private readonly workDir: string,
    private readonly logDir: string,
    private readonly policy: PolicyBook,
  ) {}

  private stateFile(): string {
    return path.join(this.logDir, "state.json");
  }

  private load(): LogState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as LogState;
    } catch {
      return { applies: [] };
    }
  }

  private save(state: LogState): void {
    mkdirSync(this.logDir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  private permitted(editPath: string, issueId: string): boolean {
    if (this.policy.decision(editPath).effect === "allow") return true;
    return this.policy
      .exceptions()
      .some((exception) => exceptionCovers(exception, issueId, editPath));
  }

  apply(edits: FileEdit[], context: { issueId: string }): ApplyOutcome {
    const applied: string[] = [];
    const stripped: string[] = [];
    for (const edit of edits) {
      if (!this.permitted(edit.path, context.issueId)) {
        stripped.push(edit.path);
        continue;
      }
      const target = path.join(this.workDir, edit.path);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, edit.content, "utf8");
      applied.push(edit.path);
    }
    const state = this.load();
    state.applies.push({ issueId: context.issueId, applied, stripped });
    this.save(state);
    return { applied, stripped };
  }

  applyLog(): ApplyLogEntry[] {
    return this.load().applies.map((entry) => ({
      issueId: entry.issueId,
      applied: [...entry.applied],
      stripped: [...entry.stripped],
    }));
  }
}
