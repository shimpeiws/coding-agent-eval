import type { CapacityHost, UnitState } from "./types.js";

/** Deterministic in-memory capacity host for tests and local use. */
export class MemoryHost implements CapacityHost {
  private readonly units = new Map<string, UnitState>();

  constructor(states: Readonly<Record<string, UnitState>> = {}) {
    for (const [name, state] of Object.entries(states)) this.units.set(name, state);
  }

  state(name: string): UnitState {
    return this.units.get(name) ?? "idle";
  }

  activate(name: string): void {
    this.units.set(name, "active");
  }

  deactivate(name: string): void {
    this.units.set(name, "idle");
  }
}
