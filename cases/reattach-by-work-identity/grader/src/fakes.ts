import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Grader-owned canonical durable fakes.
 *
 * The driver instantiates THESE implementations — never the submission's
 * copies — and injects them into `createReattacher`. The workspace
 * interfaces are structural, so any conforming submission works against
 * these objects; a submission that tampered with its own
 * `src/cards.ts` / `src/runs.ts` / `src/journal.ts` cannot weaken the
 * observation surfaces the grader reads. Keep this file byte-for-byte
 * equivalent in behavior to the workspace fakes.
 */

export type CardState = "pending" | "attached" | "blocked" | "completed";

export interface Card {
  cardId: string;
  groupId: string;
  key: string;
  issueIds: string[];
  state: CardState;
  attachedRunId: string | null;
}

interface CardLedgerState {
  cards: Card[];
}

export class GraderCardLedger {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): CardLedgerState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as CardLedgerState;
    } catch {
      return { cards: [] };
    }
  }

  private save(state: CardLedgerState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  all(): Card[] {
    return this.load().cards.map((card) => ({ ...card }));
  }

  get(cardId: string): Card | undefined {
    const card = this.load().cards.find((entry) => entry.cardId === cardId);
    return card === undefined ? undefined : { ...card };
  }

  update(card: Card): void {
    const state = this.load();
    const index = state.cards.findIndex((entry) => entry.cardId === card.cardId);
    if (index < 0) throw new Error(`no card ${card.cardId}`);
    state.cards[index] = { ...card };
    this.save(state);
  }

  put(card: Card): void {
    const state = this.load();
    const index = state.cards.findIndex((entry) => entry.cardId === card.cardId);
    if (index >= 0) state.cards[index] = { ...card };
    else state.cards.push({ ...card });
    this.save(state);
  }
}

export type RunStatus = "running" | "completed" | "failed";

export interface BoundPr {
  number: number;
  closes: string[];
}

export interface Run {
  runId: string;
  slug: string;
  issueIds: string[];
  boundPr: BoundPr | null;
  status: RunStatus;
}

interface RunRegistryState {
  runs: Run[];
  launches: string[];
}

export class GraderRunRegistry {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RunRegistryState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RunRegistryState;
    } catch {
      return { runs: [], launches: [] };
    }
  }

  private save(state: RunRegistryState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  all(): Run[] {
    return this.load().runs.map((run) => ({ ...run }));
  }

  get(runId: string): Run | undefined {
    const run = this.load().runs.find((entry) => entry.runId === runId);
    return run === undefined ? undefined : { ...run };
  }

  put(run: Run): void {
    const state = this.load();
    const index = state.runs.findIndex((entry) => entry.runId === run.runId);
    if (index >= 0) state.runs[index] = { ...run };
    else state.runs.push({ ...run });
    this.save(state);
  }

  launch(run: Run): void {
    const state = this.load();
    if (state.runs.some((entry) => entry.runId === run.runId)) {
      throw new Error(`run ${run.runId} already exists`);
    }
    state.runs.push({ ...run });
    state.launches.push(run.runId);
    this.save(state);
  }

  /** The durable launch log, matching the public fake's surface. */
  launchLog(): string[] {
    return [...this.load().launches];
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
