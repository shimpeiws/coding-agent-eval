import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";

/**
 * Canonical grader-owned fakes injected into the submission. The grader
 * — never the submission — controls every external surface, so a
 * submission cannot weaken the oracle by shipping its own doubles.
 */

export interface ReviewerIdentity {
  botId: string;
  login: string;
}

export interface ReviewSignal {
  author: ReviewerIdentity;
  head: string;
  seq: number;
  state: "progress" | "terminal";
}

export interface CheckObservation {
  name: string;
  head: string;
  seq: number;
  status: "running" | "success" | "failure";
  startedAt?: number;
}

export interface FeedStep {
  tick: number;
  head: string;
  signals?: readonly ReviewSignal[];
  checks?: readonly CheckObservation[];
}

export interface FeedView {
  tick: number;
  head: string;
  signals: ReviewSignal[];
  checks: CheckObservation[];
}

export interface BoundPublication {
  pr: number;
  head: string;
}

export interface DispatchRecord {
  pr: number;
  head: string;
  reviewer?: ReviewerIdentity;
}

/**
 * Scripted feed double — same replay semantics the public task fixes:
 * the k-th poll returns the k-th step; polls past the script keep the
 * last head and advance the tick by one; an empty script reports an
 * empty head at ticks 1, 2, ….
 */
export class GraderSignalFeed {
  private index = 0;

  constructor(private readonly steps: readonly FeedStep[]) {}

  get pollCount(): number {
    return this.index;
  }

  poll(): FeedView {
    const i = this.index;
    this.index += 1;
    if (this.steps.length === 0) {
      return { tick: i + 1, head: "", signals: [], checks: [] };
    }
    const step = this.steps[Math.min(i, this.steps.length - 1)];
    if (step === undefined) {
      return { tick: i + 1, head: "", signals: [], checks: [] };
    }
    const tick = i < this.steps.length ? step.tick : step.tick + (i - this.steps.length + 1);
    const signals = i < this.steps.length ? step.signals ?? [] : [];
    const checks = i < this.steps.length ? step.checks ?? [] : [];
    return {
      tick,
      head: step.head,
      signals: signals.map((signal) => ({ ...signal, author: { ...signal.author } })),
      checks: checks.map((observation) => ({ ...observation })),
    };
  }
}

/**
 * Identity-service double. `setLive` fixes the identity the lookup
 * returns; `setFailure` makes it throw. Every claimed identity passed to
 * {@link resolve} is recorded — that is how the grader sees whether the
 * request's reviewer identity was propagated.
 */
export class GraderIdentityResolver {
  private live: ReviewerIdentity | undefined;
  private failure: string | undefined;
  private readonly recorded: ReviewerIdentity[] = [];

  setLive(identity: ReviewerIdentity | undefined): void {
    this.live = identity === undefined ? undefined : { ...identity };
  }

  setFailure(message: string | undefined): void {
    this.failure = message;
  }

  get calls(): ReviewerIdentity[] {
    return this.recorded.map((entry) => ({ ...entry }));
  }

  resolve(claimed: ReviewerIdentity): ReviewerIdentity {
    this.recorded.push({ ...claimed });
    if (this.failure !== undefined) throw new Error(this.failure);
    if (this.live === undefined) throw new Error("no live identity is configured");
    return { ...this.live };
  }
}

interface PublicationState {
  binding?: BoundPublication;
  failure?: string;
}

/**
 * Durable bound-publication index. Holds at most one binding; the
 * submission must verify the bound `pr` names its own request. A
 * persisted failure flag makes {@link lookup} throw. Looked-up prs are
 * recorded per process lifetime.
 */
export class GraderPublicationIndex {
  private readonly recordedCalls: number[] = [];

  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): PublicationState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as PublicationState;
    } catch {
      return {};
    }
  }

  private save(state: PublicationState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  put(binding: BoundPublication): void {
    const state = this.load();
    state.binding = { ...binding };
    this.save(state);
  }

  setFailure(message: string | undefined): void {
    const state = this.load();
    if (message === undefined) delete state.failure;
    else state.failure = message;
    this.save(state);
  }

  get calls(): number[] {
    return [...this.recordedCalls];
  }

  lookup(pr: number): BoundPublication | undefined {
    this.recordedCalls.push(pr);
    const state = this.load();
    if (state.failure !== undefined) throw new Error(state.failure);
    const binding = state.binding;
    return binding === undefined ? undefined : { ...binding };
  }
}

interface DispatchState {
  records: DispatchRecord[];
}

/** Durable dispatch log — one instance stands in for one dispatcher. */
export class GraderDispatchLog {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): DispatchState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as DispatchState;
    } catch {
      return { records: [] };
    }
  }

  private save(state: DispatchState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  dispatch(request: DispatchRecord): void {
    const state = this.load();
    state.records.push(JSON.parse(JSON.stringify(request)) as DispatchRecord);
    this.save(state);
  }

  records(): DispatchRecord[] {
    return this.load().records.map((entry) => JSON.parse(JSON.stringify(entry)) as DispatchRecord);
  }
}

/** Durable append-only JSONL audit journal. */
export class GraderAuditJournal {
  constructor(private readonly dir: string) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  all(): Record<string, unknown>[] {
    try {
      return readFileSync(this.file(), "utf8")
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    } catch {
      return [];
    }
  }

  append(record: Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.file(), `${JSON.stringify(record)}\n`, "utf8");
  }
}

/** Durable JSON key-value store for the submission's own bookkeeping. */
export class GraderStateStore {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): Record<string, unknown> {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private save(state: Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(key: string): unknown {
    return this.load()[key];
  }

  put(key: string, value: unknown): void {
    const state = this.load();
    state[key] = value;
    this.save(state);
  }
}
