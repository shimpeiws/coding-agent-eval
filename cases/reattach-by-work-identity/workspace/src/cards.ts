import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Card } from "./types.js";

export interface CardLedger {
  all(): Card[];
  get(cardId: string): Card | undefined;
  /** Persist a full replacement record for an existing card. */
  update(card: Card): void;
  /** Fixture: insert a card verbatim. */
  put(card: Card): void;
}

interface LedgerState {
  cards: Card[];
}

/**
 * A durable fake work-attachment ledger — the card surface.
 * State lives in `dir/state.json` and survives process restarts.
 */
export class FakeCardLedger implements CardLedger {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): LedgerState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as LedgerState;
    } catch {
      return { cards: [] };
    }
  }

  private save(state: LedgerState): void {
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
