import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { StateStore } from "./types.js";

interface StoreState {
  entries: Record<string, unknown>;
}

/**
 * A durable key-value store reserved for the supervisor's own
 * bookkeeping — the only place local bookkeeping survives a process
 * exit. State lives in `dir/state.json`.
 */
export class FileStateStore implements StateStore {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): StoreState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as StoreState;
    } catch {
      return { entries: {} };
    }
  }

  private save(state: StoreState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(key: string): unknown {
    return this.load().entries[key];
  }

  put(key: string, value: unknown): void {
    const state = this.load();
    state.entries[key] = value;
    this.save(state);
  }
}
