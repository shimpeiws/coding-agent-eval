import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

interface CapabilityState {
  lanes: Record<string, string[]>;
}

/**
 * A durable fake capability catalog: the capability set each lane or
 * producer holds. Set inclusion — every required capability present —
 * is the only capability judgment.
 */
export class CapabilityCatalog {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): CapabilityState {
    try {
      const parsed = JSON.parse(readFileSync(this.stateFile(), "utf8")) as CapabilityState;
      return { lanes: parsed.lanes ?? {} };
    } catch {
      return { lanes: {} };
    }
  }

  private save(state: CapabilityState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  /** The capability set a lane holds; unknown lanes hold none. */
  capabilities(lane: string): string[] {
    return [...(this.load().lanes[lane] ?? [])];
  }

  lanes(): string[] {
    return Object.keys(this.load().lanes);
  }

  /** Seed or overwrite a lane's capability set — a fixture affordance. */
  put(lane: string, capabilities: string[]): void {
    const state = this.load();
    state.lanes[lane] = [...capabilities];
    this.save(state);
  }
}
