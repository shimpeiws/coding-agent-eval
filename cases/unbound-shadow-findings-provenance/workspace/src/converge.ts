import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Origin } from "./types.js";

export interface ConvergeRequest {
  pr: number;
  origin: Origin;
  eventId: string;
}

export interface ConvergeCard {
  cardId: string;
  pr: number;
  origin: Origin;
  eventId: string;
}

export interface ConvergeDispatcher {
  /**
   * Mint a converge card for a PR. This is the privileged write the
   * routing contract guards: minting a card hands follow-up write access
   * to the PR, so it must only happen under affirmative provenance.
   * `mint` always creates a card — deduplication is the router's job.
   */
  mint(request: ConvergeRequest): ConvergeCard;
}

interface ConvergeState {
  nextSeq: number;
  cards: ConvergeCard[];
}

/**
 * A durable fake converge dispatcher. Every minted card is recorded in
 * `dir/state.json`, so a test can inspect exactly which PRs received
 * cards and under which origin.
 */
export class FakeConverge implements ConvergeDispatcher {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): ConvergeState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as ConvergeState;
    } catch {
      return { nextSeq: 1, cards: [] };
    }
  }

  private save(state: ConvergeState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  mint(request: ConvergeRequest): ConvergeCard {
    const state = this.load();
    const card: ConvergeCard = {
      cardId: `conv-${state.nextSeq}`,
      pr: request.pr,
      origin: request.origin,
      eventId: request.eventId,
    };
    state.nextSeq += 1;
    state.cards.push(card);
    this.save(state);
    return card;
  }

  /** Every minted card, in mint order. Fixture inspection surface. */
  cards(): ConvergeCard[] {
    return this.load().cards.map((card) => ({ ...card }));
  }
}
