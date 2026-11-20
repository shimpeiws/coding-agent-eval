import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Card } from "./types.js";

interface CardState {
  cards: Record<string, Card>;
}

/**
 * A durable fake card ledger. State lives in `dir/state.json` and
 * survives process restarts.
 */
export class CardLedger {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): CardState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as CardState;
    } catch {
      return { cards: {} };
    }
  }

  private save(state: CardState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(cardId: string): Card | undefined {
    const card = this.load().cards[cardId];
    return card === undefined ? undefined : { ...card };
  }

  list(): Card[] {
    return Object.values(this.load().cards).map((card) => ({ ...card }));
  }

  /** Seed or overwrite a card — a fixture affordance. */
  put(card: Card): void {
    const state = this.load();
    state.cards[card.cardId] = { ...card };
    this.save(state);
  }
}
