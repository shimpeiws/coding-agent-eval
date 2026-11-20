import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ToolRegistry } from "./registry.js";

export interface InvokeLogEntry {
  tool: string;
  args: Record<string, unknown>;
}

export interface SideEffectEntry {
  tool: string;
  path: string;
  content: string;
}

export interface ToolExecutor {
  /**
   * Actually run a tool. Every invocation is durable in `callLog`;
   * write-kind tools also record a durable side effect. Throws when
   * the tool is not in the registry.
   */
  invoke(tool: string, args: Record<string, unknown>): unknown;
  /** Every tool invocation performed, in order. */
  callLog(): InvokeLogEntry[];
  /** Every write-kind side effect performed, in order. */
  sideEffects(): SideEffectEntry[];
  /** Fixture/test hook — seed read data returned by read tools. */
  putData(path: string, content: string): void;
}

interface ExecutorState {
  data: Record<string, string>;
  calls: InvokeLogEntry[];
  effects: SideEffectEntry[];
}

/**
 * A durable executor standing in for the MCP host. `callLog` is the
 * ground truth for "was this tool actually run" and `sideEffects` is
 * the ground truth for "did a write tool change anything" — a denied
 * call leaves neither.
 */
export class FakeToolExecutor implements ToolExecutor {
  constructor(
    private readonly dir: string,
    private readonly registry: ToolRegistry,
  ) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): ExecutorState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as ExecutorState;
    } catch {
      return { data: {}, calls: [], effects: [] };
    }
  }

  private save(state: ExecutorState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  invoke(tool: string, args: Record<string, unknown>): unknown {
    const spec = this.registry.get(tool);
    if (spec === undefined) throw new Error(`unknown tool ${tool}`);
    const state = this.load();
    state.calls.push({ tool, args: { ...args } });
    if (spec.kind === "write") {
      const effect = {
        tool,
        path: String(args["path"] ?? ""),
        content: String(args["content"] ?? ""),
      };
      state.effects.push(effect);
      this.save(state);
      return { written: effect.path };
    }
    this.save(state);
    const target = String(args["path"] ?? "");
    return { path: target, content: state.data[target] ?? null };
  }

  callLog(): InvokeLogEntry[] {
    return this.load().calls.map((entry) => ({ tool: entry.tool, args: { ...entry.args } }));
  }

  sideEffects(): SideEffectEntry[] {
    return this.load().effects.map((entry) => ({ ...entry }));
  }

  putData(filePath: string, content: string): void {
    const state = this.load();
    state.data[filePath] = content;
    this.save(state);
  }
}
