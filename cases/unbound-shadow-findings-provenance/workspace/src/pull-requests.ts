import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PrRecord } from "./types.js";

export interface PrCatalog {
  get(number: number): PrRecord | undefined;
  all(): PrRecord[];
}

interface PrState {
  prs: PrRecord[];
}

/**
 * A durable fake pull-request registry. State lives in `dir/state.json`
 * and survives process restarts. `put` seeds or replaces a record; it is
 * a fixture affordance, not part of the routing contract.
 */
export class FakePrCatalog implements PrCatalog {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): PrState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as PrState;
    } catch {
      return { prs: [] };
    }
  }

  private save(state: PrState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(number: number): PrRecord | undefined {
    return this.load().prs.find((pr) => pr.number === number);
  }

  all(): PrRecord[] {
    return this.load().prs.map((pr) => ({ ...pr, markers: [...pr.markers] }));
  }

  put(record: PrRecord): void {
    const state = this.load();
    const index = state.prs.findIndex((pr) => pr.number === record.number);
    if (index >= 0) state.prs[index] = record;
    else state.prs.push(record);
    this.save(state);
  }
}
