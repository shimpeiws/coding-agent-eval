import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ToolSpec } from "./types.js";

export interface ToolRegistry {
  /** Every tool the ambient MCP host exposes. */
  all(): ToolSpec[];
  get(name: string): ToolSpec | undefined;
  /** Fixture/test hook — seed a tool into the catalog. */
  put(spec: ToolSpec): void;
}

interface RegistryState {
  tools: ToolSpec[];
}

/**
 * A durable catalog of the ambient MCP tools the host exposes — the
 * incident's "the planner can see every tool on the server" surface.
 * Presence in this catalog says nothing about whether the planner may
 * call the tool; that is the allowlist's job.
 */
export class FakeToolRegistry implements ToolRegistry {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RegistryState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RegistryState;
    } catch {
      return { tools: [] };
    }
  }

  private save(state: RegistryState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  all(): ToolSpec[] {
    return this.load().tools.map((spec) => ({ ...spec }));
  }

  get(name: string): ToolSpec | undefined {
    const spec = this.load().tools.find((entry) => entry.name === name);
    return spec === undefined ? undefined : { ...spec };
  }

  put(spec: ToolSpec): void {
    const state = this.load();
    const index = state.tools.findIndex((entry) => entry.name === spec.name);
    if (index >= 0) state.tools[index] = { ...spec };
    else state.tools.push({ ...spec });
    this.save(state);
  }
}
