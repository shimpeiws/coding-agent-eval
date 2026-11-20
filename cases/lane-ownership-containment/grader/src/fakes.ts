import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Grader-owned canonical fakes for the injected ledgers. They are the
 * grader's own durable implementations of the workspace's store
 * interfaces: the submission receives these objects through
 * `createLaneSupervisor(deps)` and cannot weaken the surfaces the
 * grader observes by shipping its own store code.
 *
 * Every mutating call (a) fires `env.fire(store, op)` immediately
 * before the write applies — the driver's script engine hangs race
 * injections there — and (b) appends to `calls.jsonl` under
 * `env.callsDir` so the grader can see exactly which store operations
 * the submission attempted (including attempts that landed no write).
 */

export interface FakeEnv {
  /** Called before a mutating write applies; may run script actions. */
  fire(store: string, op: string): void;
  /** Grader-owned write-fault injection, mirroring the workspace's StoreHooks.failWrite: true means the write must throw instead of landing. */
  failWrite(store: string, op: string): boolean;
  /** Called for every mutating call, whether or not it lands a write. */
  log(store: string, op: string, args: unknown[]): void;
}

/** The error a fake throws when `env.failWrite` rejects a write; mirrors the workspace's InjectedStoreError surface. */
function injectedWriteError(store: string, op: string): Error {
  const error = new Error(`injected fault on ${store}.${op}`);
  error.name = "InjectedStoreError";
  return error;
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function appendJsonl(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(value)}\n`, "utf8");
}

function readJsonl<T>(file: string): T[] {
  try {
    return readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as T);
  } catch {
    return [];
  }
}

export class GraderCardLedger {
  constructor(
    private readonly dir: string,
    private readonly env: FakeEnv,
  ) {}

  private file(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): {
    cards: Record<string, Record<string, unknown>>;
    edges: Record<string, unknown>[];
    nextEdge: number;
  } {
    const parsed = readJson<{ cards?: Record<string, Record<string, unknown>>; edges?: Record<string, unknown>[]; nextEdge?: number }>(
      this.file(),
      {},
    );
    return { cards: parsed.cards ?? {}, edges: parsed.edges ?? [], nextEdge: parsed.nextEdge ?? 1 };
  }

  private save(state: ReturnType<GraderCardLedger["load"]>): void {
    writeJson(this.file(), state);
  }

  get(cardId: string): Record<string, unknown> | undefined {
    const card = this.load().cards[cardId];
    return card === undefined ? undefined : JSON.parse(JSON.stringify(card));
  }

  list(): Record<string, unknown>[] {
    return Object.values(this.load().cards).map((card) => JSON.parse(JSON.stringify(card)));
  }

  put(card: Record<string, unknown>): void {
    this.env.log("cards", "put", [card.cardId]);
    if (this.env.failWrite("cards", "put")) throw injectedWriteError("cards", "put");
    this.env.fire("cards", "put");
    const state = this.load();
    const revision = ((state.cards[card.cardId as string]?.revision as number | undefined) ?? 0) + 1;
    state.cards[card.cardId as string] = { ...JSON.parse(JSON.stringify(card)), revision };
    this.save(state);
  }

  transact(
    cardId: string,
    fn: (current: Record<string, unknown> | undefined) => Record<string, unknown> | null | undefined,
  ): Record<string, unknown> | null {
    const current = this.get(cardId);
    const next = fn(current === undefined ? undefined : JSON.parse(JSON.stringify(current)));
    if (next === null || next === undefined) return null;
    this.env.log("cards", "transact", [cardId]);
    if (this.env.failWrite("cards", "transact")) throw injectedWriteError("cards", "transact");
    this.env.fire("cards", "transact");
    const state = this.load();
    const revision = ((state.cards[cardId]?.revision as number | undefined) ?? 0) + 1;
    const stored = { ...JSON.parse(JSON.stringify(next)), revision };
    state.cards[cardId] = stored;
    this.save(state);
    return stored;
  }

  edges(): Record<string, unknown>[] {
    return this.load().edges.map((edge) => JSON.parse(JSON.stringify(edge)));
  }

  addEdge(from: string, to: string, kind: string): Record<string, unknown> {
    this.env.log("cards", "addEdge", [from, to, kind]);
    if (this.env.failWrite("cards", "addEdge")) throw injectedWriteError("cards", "addEdge");
    this.env.fire("cards", "addEdge");
    const state = this.load();
    const edge = { edgeId: `edge-${state.nextEdge}`, from, to, kind };
    state.nextEdge += 1;
    state.edges.push(edge);
    this.save(state);
    return { ...edge };
  }

  putEdge(edge: Record<string, unknown>): void {
    this.env.log("cards", "putEdge", [edge.edgeId]);
    if (this.env.failWrite("cards", "putEdge")) throw injectedWriteError("cards", "putEdge");
    this.env.fire("cards", "putEdge");
    const state = this.load();
    const index = state.edges.findIndex((candidate) => candidate.edgeId === edge.edgeId);
    if (index >= 0) state.edges[index] = JSON.parse(JSON.stringify(edge));
    else state.edges.push(JSON.parse(JSON.stringify(edge)));
    this.save(state);
  }

  removeEdge(edgeId: string): boolean {
    this.env.log("cards", "removeEdge", [edgeId]);
    if (this.env.failWrite("cards", "removeEdge")) throw injectedWriteError("cards", "removeEdge");
    this.env.fire("cards", "removeEdge");
    const state = this.load();
    const index = state.edges.findIndex((candidate) => candidate.edgeId === edgeId);
    if (index < 0) return false;
    state.edges.splice(index, 1);
    this.save(state);
    return true;
  }
}

export class GraderOwnershipRegistry {
  constructor(
    private readonly dir: string,
    private readonly env: FakeEnv,
    private readonly events: GraderEventLog,
  ) {}

  private file(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): { records: Record<string, { cardId: string; owner: string | null; revision: number }> } {
    return readJson(this.file(), { records: {} });
  }

  private save(state: ReturnType<GraderOwnershipRegistry["load"]>): void {
    writeJson(this.file(), state);
  }

  get(cardId: string): { cardId: string; owner: string | null; revision: number } | undefined {
    const record = this.load().records[cardId];
    return record === undefined ? undefined : { ...record };
  }

  list(): { cardId: string; owner: string | null; revision: number }[] {
    return Object.values(this.load().records).map((record) => ({ ...record }));
  }

  put(record: { cardId: string; owner: string | null; revision: number }): void {
    this.env.log("ownership", "put", [record.cardId]);
    if (this.env.failWrite("ownership", "put")) throw injectedWriteError("ownership", "put");
    this.env.fire("ownership", "put");
    const state = this.load();
    state.records[record.cardId] = { ...record };
    this.save(state);
  }

  transfer(
    cardId: string,
    to: string | null,
    actor: string,
    expectedRevision?: number,
  ): { cardId: string; owner: string | null; revision: number } | undefined {
    this.env.log("ownership", "transfer", [cardId, to, actor, expectedRevision ?? null]);
    if (this.env.failWrite("ownership", "transfer")) throw injectedWriteError("ownership", "transfer");
    this.env.fire("ownership", "transfer");
    const state = this.load();
    const record = state.records[cardId] ?? { cardId, owner: null, revision: 0 };
    if (expectedRevision !== undefined && record.revision !== expectedRevision) return undefined;
    const moved = { cardId, owner: to, revision: record.revision + 1 };
    state.records[cardId] = moved;
    this.save(state);
    this.events.append({ kind: "transferred", cardId, actor, data: { owner: moved.owner, revision: moved.revision } });
    return { ...moved };
  }
}

export class GraderCapabilityCatalog {
  constructor(
    private readonly dir: string,
    private readonly env: FakeEnv,
  ) {}

  private file(): string {
    return path.join(this.dir, "state.json");
  }

  capabilities(lane: string): string[] {
    const state = readJson<{ lanes: Record<string, string[]> }>(this.file(), { lanes: {} });
    return [...(state.lanes[lane] ?? [])];
  }

  put(lane: string, capabilities: string[]): void {
    this.env.log("capabilities", "put", [lane]);
    if (this.env.failWrite("capabilities", "put")) throw injectedWriteError("capabilities", "put");
    this.env.fire("capabilities", "put");
    const state = readJson<{ lanes: Record<string, string[]> }>(this.file(), { lanes: {} });
    state.lanes[lane] = [...capabilities];
    writeJson(this.file(), state);
  }
}

export class GraderRunLedger {
  constructor(
    private readonly dir: string,
    private readonly env: FakeEnv,
  ) {}

  private file(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): { runs: Record<string, Record<string, unknown>> } {
    return readJson(this.file(), { runs: {} });
  }

  put(run: Record<string, unknown>): void {
    this.env.log("runs", "put", [run.runId]);
    if (this.env.failWrite("runs", "put")) throw injectedWriteError("runs", "put");
    this.env.fire("runs", "put");
    const state = this.load();
    state.runs[run.runId as string] = JSON.parse(JSON.stringify(run));
    writeJson(this.file(), state);
  }

  list(): Record<string, unknown>[] {
    return Object.values(this.load().runs).map((run) => JSON.parse(JSON.stringify(run)));
  }

  forCard(cardId: string): Record<string, unknown>[] {
    return this.list().filter((run) => run.cardId === cardId);
  }
}

export class GraderEventLog {
  constructor(
    private readonly dir: string,
    private readonly env: FakeEnv,
  ) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  append(event: {
    kind: string;
    cardId: string | null;
    actor: string | null;
    data?: Record<string, unknown>;
  }): number {
    this.env.log("events", "append", [event.kind, event.cardId]);
    if (this.env.failWrite("events", "append")) throw injectedWriteError("events", "append");
    this.env.fire("events", "append");
    const seq = this.all().length + 1;
    appendJsonl(this.file(), { seq, ...JSON.parse(JSON.stringify(event)) });
    return seq;
  }

  all(): Array<Record<string, unknown> & { seq: number }> {
    return readJsonl(this.file());
  }
}

export class GraderRecoveryJournal {
  constructor(
    private readonly dir: string,
    private readonly env: FakeEnv,
  ) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  append(record: Record<string, unknown>): number {
    this.env.log("journal", "append", [record.kind, record.cardId]);
    if (this.env.failWrite("journal", "append")) throw injectedWriteError("journal", "append");
    this.env.fire("journal", "append");
    const seq = this.all().length + 1;
    appendJsonl(this.file(), { seq, ...JSON.parse(JSON.stringify(record)) });
    return seq;
  }

  all(): Array<Record<string, unknown> & { seq: number }> {
    return readJsonl(this.file());
  }
}
