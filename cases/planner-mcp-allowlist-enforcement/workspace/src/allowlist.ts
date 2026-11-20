import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export interface ToolAllowlist {
  /** True when the planner is explicitly allowed to call `tool`. */
  allowed(tool: string): boolean;
  /** The explicit grant list — membership here is the only authority. */
  entries(): string[];
  /** Fixture/test hook — seed a grant. */
  put(tool: string): void;
}

interface AllowlistState {
  tools: string[];
}

/**
 * A durable planner allowlist: the explicit set of tool names the
 * planner may call. Everything else the host exposes — including
 * perfectly ordinary read tools — is ambient and must be denied
 * before execution.
 */
export class FakeToolAllowlist implements ToolAllowlist {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): AllowlistState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as AllowlistState;
    } catch {
      return { tools: [] };
    }
  }

  private save(state: AllowlistState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  allowed(tool: string): boolean {
    return this.load().tools.includes(tool);
  }

  entries(): string[] {
    return [...this.load().tools];
  }

  put(tool: string): void {
    const state = this.load();
    if (!state.tools.includes(tool)) state.tools.push(tool);
    this.save(state);
  }
}
