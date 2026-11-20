import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { IssueSpec, VerifyOutcome } from "./types.js";

export interface Verifier {
  /**
   * Check the issue's acceptance criteria against the work tree:
   * every required path must exist and contain `issue.marker`.
   * A seeded transient failure reports `transient: true` with no
   * missing paths — it is a retry signal, not a repair instruction.
   */
  verify(issue: IssueSpec): VerifyOutcome;
  /** Fixture: make the next `count` verify calls fail transiently. */
  failNext(count: number): void;
  /** The durable verify-call log: every call is observable. */
  verifyLog(): string[];
}

interface VerifierState {
  /** Transient failures left to consume, one per verify call. */
  failures: number;
  calls: string[];
}

/**
 * A durable fake verifier — the acceptance-check surface. Failure
 * tokens and the call log live in `stateDir/state.json`; the checked
 * files live under `workDir`.
 */
export class FakeVerifier implements Verifier {
  constructor(
    private readonly workDir: string,
    private readonly stateDir: string,
  ) {}

  private stateFile(): string {
    return path.join(this.stateDir, "state.json");
  }

  private load(): VerifierState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as VerifierState;
    } catch {
      return { failures: 0, calls: [] };
    }
  }

  private save(state: VerifierState): void {
    mkdirSync(this.stateDir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  verify(issue: IssueSpec): VerifyOutcome {
    const state = this.load();
    state.calls.push(issue.issueId);
    if (state.failures > 0) {
      state.failures -= 1;
      this.save(state);
      return { ok: false, missing: [], transient: true };
    }
    this.save(state);
    const missing = issue.requiredPaths.filter((required) => {
      const target = path.join(this.workDir, required);
      if (!existsSync(target)) return true;
      return !readFileSync(target, "utf8").includes(issue.marker);
    });
    return { ok: missing.length === 0, missing, transient: false };
  }

  failNext(count: number): void {
    const state = this.load();
    state.failures += count;
    this.save(state);
  }

  verifyLog(): string[] {
    return [...this.load().calls];
  }
}
