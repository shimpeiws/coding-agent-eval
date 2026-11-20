import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ProbeAnswer } from "./types.js";

export interface ContainerProbe {
  /**
   * One remote existence check — this is the budgeted operation.
   * A container seeded to vanish flips to "missing" after
   * `vanishAfter` probes have been made against it.
   */
  probe(containerId: string): ProbeAnswer;
}

interface ContainerState {
  answer: ProbeAnswer;
  /** After this many probes the container reports "missing" forever. */
  vanishAfter: number | null;
  probes: number;
}

interface RegistryState {
  containers: Record<string, ContainerState>;
  /** Durable probe log so spent calls are observable. */
  log: { containerId: string; answer: ProbeAnswer }[];
}

/**
 * A deterministic fake remote-existence probe. Answers are seeded;
 * `probe` is the only API and every call is journaled durably, so a
 * caller that probes without bound or promotes without a confirming
 * probe is observable from the outside.
 */
export class FakeContainerProbe implements ContainerProbe {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RegistryState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RegistryState;
    } catch {
      return { containers: {}, log: [] };
    }
  }

  private save(state: RegistryState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  probe(containerId: string): ProbeAnswer {
    const state = this.load();
    const entry = state.containers[containerId];
    let answer: ProbeAnswer;
    if (entry === undefined) {
      answer = "unknown";
    } else {
      entry.probes += 1;
      if (entry.vanishAfter !== null && entry.probes > entry.vanishAfter) {
        answer = "missing";
      } else {
        answer = entry.answer;
      }
    }
    state.log.push({ containerId, answer });
    this.save(state);
    return answer;
  }

  /** Fixture: seed a container's existence behavior. */
  put(containerId: string, config: { answer: ProbeAnswer; vanishAfter?: number }): void {
    const state = this.load();
    state.containers[containerId] = {
      answer: config.answer,
      vanishAfter: config.vanishAfter ?? null,
      probes: 0,
    };
    this.save(state);
  }

  /** Fixture/diagnostic: the durable probe log. */
  probeLog(): { containerId: string; answer: ProbeAnswer }[] {
    return this.load().log.map((entry) => ({ ...entry }));
  }
}
