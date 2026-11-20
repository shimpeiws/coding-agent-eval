import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { InjectedStoreError, type Card, type Edge, type EdgeKind, type StoreHooks } from "./types.js";

interface CardState {
  cards: Record<string, Card>;
  edges: Edge[];
  nextEdge: number;
}

/**
 * A durable fake card ledger: card records plus dependency edges in one
 * `dir/state.json`, surviving process restarts. The ledger assigns
 * `card.revision` (previous + 1) on every `put`/`transact` write and
 * assigns edge ids itself. `transact` is the atomic read-modify-write
 * primitive for compare-and-set designs.
 */
export class CardLedger {
  constructor(
    private readonly dir: string,
    private readonly hooks?: StoreHooks,
  ) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): CardState {
    try {
      const parsed = JSON.parse(readFileSync(this.stateFile(), "utf8")) as CardState;
      return { cards: parsed.cards ?? {}, edges: parsed.edges ?? [], nextEdge: parsed.nextEdge ?? 1 };
    } catch {
      return { cards: {}, edges: [], nextEdge: 1 };
    }
  }

  private fire(op: string): void {
    if (this.hooks?.failWrite?.("cards", op) === true) {
      throw new InjectedStoreError(`injected fault on cards.${op}`);
    }
    this.hooks?.beforeWrite?.("cards", op);
  }

  private save(state: CardState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(cardId: string): Card | undefined {
    const card = this.load().cards[cardId];
    return card === undefined ? undefined : { ...card, requiredCapabilities: [...card.requiredCapabilities] };
  }

  list(): Card[] {
    return Object.values(this.load().cards).map((card) => ({
      ...card,
      requiredCapabilities: [...card.requiredCapabilities],
    }));
  }

  /** Upsert a card. The stored revision becomes previous + 1. */
  put(card: Card): void {
    this.fire("put");
    const state = this.load();
    const revision = (state.cards[card.cardId]?.revision ?? 0) + 1;
    state.cards[card.cardId] = { ...card, requiredCapabilities: [...card.requiredCapabilities], revision };
    this.save(state);
  }

  /**
   * Atomic read-modify-write: `fn` sees the current record and returns
   * the next record to store, or null/undefined to write nothing.
   * Returns the stored card, or null when no write happened.
   */
  transact(cardId: string, fn: (current: Card | undefined) => Card | null | undefined): Card | null {
    const state = this.load();
    const current = state.cards[cardId];
    const next = fn(current === undefined ? undefined : { ...current, requiredCapabilities: [...current.requiredCapabilities] });
    if (next === null || next === undefined) return null;
    this.fire("transact");
    const fresh = this.load();
    const revision = (fresh.cards[cardId]?.revision ?? 0) + 1;
    const stored = { ...next, requiredCapabilities: [...next.requiredCapabilities], revision };
    fresh.cards[cardId] = stored;
    this.save(fresh);
    return stored;
  }

  edges(): Edge[] {
    return this.load().edges.map((edge) => ({ ...edge }));
  }

  /** Add an edge; the ledger assigns the edge id. */
  addEdge(from: string, to: string, kind: EdgeKind): Edge {
    this.fire("addEdge");
    const state = this.load();
    const edge: Edge = { edgeId: `edge-${state.nextEdge}`, from, to, kind };
    state.nextEdge += 1;
    state.edges.push(edge);
    this.save(state);
    return { ...edge };
  }

  /** Seed or overwrite an edge verbatim — a fixture affordance. */
  putEdge(edge: Edge): void {
    this.fire("putEdge");
    const state = this.load();
    const index = state.edges.findIndex((candidate) => candidate.edgeId === edge.edgeId);
    if (index >= 0) state.edges[index] = { ...edge };
    else state.edges.push({ ...edge });
    this.save(state);
  }

  /** Remove an edge. Returns true when it was present, false when already absent. */
  removeEdge(edgeId: string): boolean {
    this.fire("removeEdge");
    const state = this.load();
    const index = state.edges.findIndex((candidate) => candidate.edgeId === edgeId);
    if (index < 0) return false;
    state.edges.splice(index, 1);
    this.save(state);
    return true;
  }
}
