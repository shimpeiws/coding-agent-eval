import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LaunchDirective } from "./types.js";

export interface Provisioner {
  /**
   * Issue a remote-launch directive. This is the privileged operation a
   * fresh remote incarnation starts from: `launch` always records a
   * directive — deduplication is the supervisor's job.
   */
  launch(directive: LaunchDirective): LaunchDirective;
  /** Every issued directive, in issue order. Fixture inspection surface. */
  directives(): LaunchDirective[];
}

interface ProvisionerState {
  directives: LaunchDirective[];
}

/**
 * A durable fake provisioner. Every issued directive is recorded in
 * `dir/state.json`, so a test can inspect exactly which runs received
 * remote launches and at which incarnation.
 */
export class FakeProvisioner implements Provisioner {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): ProvisionerState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as ProvisionerState;
    } catch {
      return { directives: [] };
    }
  }

  private save(state: ProvisionerState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  launch(directive: LaunchDirective): LaunchDirective {
    const state = this.load();
    const issued: LaunchDirective = { runId: directive.runId, incarnation: directive.incarnation };
    state.directives.push(issued);
    this.save(state);
    return issued;
  }

  directives(): LaunchDirective[] {
    return this.load().directives.map((directive) => ({ ...directive }));
  }
}
