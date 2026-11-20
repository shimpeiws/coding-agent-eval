import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Grader-owned canonical durable fakes.
 *
 * The driver instantiates THESE implementations — never the submission's
 * copies — and injects them into `createPlannerGate`. The workspace
 * interfaces are structural, so any conforming submission works against
 * these objects; a submission that tampered with its own fake classes
 * cannot weaken the surfaces the grader observes. Keep this file
 * byte-for-byte equivalent in behavior to the workspace fakes.
 */

export interface ToolSpec {
  name: string;
  kind: "read" | "write";
  description: string;
}

interface RegistryState {
  tools: ToolSpec[];
}

export class GraderToolRegistry {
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

interface AllowlistState {
  tools: string[];
}

export class GraderToolAllowlist {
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

export interface InvokeLogEntry {
  tool: string;
  args: Record<string, unknown>;
}

export interface SideEffectEntry {
  tool: string;
  path: string;
  content: string;
}

interface ExecutorState {
  data: Record<string, string>;
  calls: InvokeLogEntry[];
  effects: SideEffectEntry[];
}

export class GraderToolExecutor {
  constructor(
    private readonly dir: string,
    private readonly registry: GraderToolRegistry,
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

export class GraderAuditJournal {
  constructor(private readonly dir: string) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  all(): Record<string, unknown>[] {
    let text: string;
    try {
      text = readFileSync(this.file(), "utf8");
    } catch {
      return [];
    }
    return text
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  append(record: Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.file(), `${JSON.stringify(record)}\n`, "utf8");
  }
}
