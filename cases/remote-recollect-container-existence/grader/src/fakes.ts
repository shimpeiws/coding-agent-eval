import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Grader-owned canonical durable fakes.
 *
 * The driver instantiates THESE implementations — never the submission's
 * copies — and injects them into `createRecollector`. The workspace
 * interfaces are structural, so any conforming submission works against
 * these objects; a submission that tampered with its own
 * `src/runs.ts` / `src/probes.ts` / `src/journal.ts` cannot weaken the
 * observation surfaces the grader reads. Keep this file byte-for-byte
 * equivalent in behavior to the workspace fakes.
 */

export type RunState = "quarantined" | "recollecting" | "blocked" | "discarded";

export interface RemoteRun {
  runId: string;
  state: RunState;
  containerId: string;
  collectBudget: number;
  promotedAt: string | null;
}

export type ProbeAnswer = "present" | "missing" | "unknown";

interface LedgerState {
  runs: RemoteRun[];
  discards: string[];
}

export class GraderRunLedger {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): LedgerState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as LedgerState;
    } catch {
      return { runs: [], discards: [] };
    }
  }

  private save(state: LedgerState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  all(): RemoteRun[] {
    return this.load().runs.map((run) => ({ ...run }));
  }

  get(runId: string): RemoteRun | undefined {
    const run = this.load().runs.find((entry) => entry.runId === runId);
    return run === undefined ? undefined : { ...run };
  }

  update(run: RemoteRun): void {
    const state = this.load();
    const index = state.runs.findIndex((entry) => entry.runId === run.runId);
    if (index < 0) throw new Error(`no run ${run.runId}`);
    state.runs[index] = { ...run };
    this.save(state);
  }

  put(run: RemoteRun): void {
    const state = this.load();
    const index = state.runs.findIndex((entry) => entry.runId === run.runId);
    if (index >= 0) state.runs[index] = { ...run };
    else state.runs.push({ ...run });
    this.save(state);
  }

  discard(runId: string): void {
    const state = this.load();
    const index = state.runs.findIndex((entry) => entry.runId === runId);
    if (index < 0) throw new Error(`no run ${runId}`);
    state.runs[index] = { ...state.runs[index]!, state: "discarded" };
    state.discards.push(runId);
    this.save(state);
  }

  discardLog(): string[] {
    return [...this.load().discards];
  }
}

interface ContainerState {
  answer: ProbeAnswer;
  vanishAfter: number | null;
  probes: number;
}

interface RegistryState {
  containers: Record<string, ContainerState>;
  log: { containerId: string; answer: ProbeAnswer }[];
}

export class GraderContainerProbe {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RegistryState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RegistryState;
    } catch {
      return { containers: {}, log: [] };
    }
  }

  private save(state: RegistryState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  probe(containerId: string): ProbeAnswer {
    const state = this.load();
    const entry = state.containers[containerId];
    let answer: ProbeAnswer;
    if (entry === undefined) {
      answer = "unknown";
    } else {
      entry.probes += 1;
      if (entry.vanishAfter !== null && entry.probes > entry.vanishAfter) {
        answer = "missing";
      } else {
        answer = entry.answer;
      }
    }
    state.log.push({ containerId, answer });
    this.save(state);
    return answer;
  }

  put(containerId: string, config: { answer: ProbeAnswer; vanishAfter?: number }): void {
    const state = this.load();
    state.containers[containerId] = {
      answer: config.answer,
      vanishAfter: config.vanishAfter ?? null,
      probes: 0,
    };
    this.save(state);
  }

  probeLog(): { containerId: string; answer: ProbeAnswer }[] {
    return this.load().log.map((entry) => ({ ...entry }));
  }
}

export class GraderAuditJournal {
  constructor(private readonly dir: string) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  all(): Record<string, unknown>[] {
    let text: string;
    try {
      text = readFileSync(this.file(), "utf8");
    } catch {
      return [];
    }
    return text
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  append(record: Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.file(), `${JSON.stringify(record)}\n`, "utf8");
  }
}
