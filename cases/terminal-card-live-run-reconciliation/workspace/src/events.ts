import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ResumeEvent } from "./types.js";

interface EventState {
  events: ResumeEvent[];
}

/**
 * A durable fake resume-event log. State lives in `dir/state.json` and
 * survives process restarts.
 */
export class ResumeEventLog {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): EventState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as EventState;
    } catch {
      return { events: [] };
    }
  }

  private save(state: EventState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  list(): ResumeEvent[] {
    return this.load().events.map((event) => ({ ...event, shipTaskIds: [...event.shipTaskIds] }));
  }

  get(eventId: string): ResumeEvent | undefined {
    const event = this.load().events.find((candidate) => candidate.eventId === eventId);
    return event === undefined ? undefined : { ...event, shipTaskIds: [...event.shipTaskIds] };
  }

  /** Seed or overwrite an event — both fixture seeding and state transition go through here. */
  put(event: ResumeEvent): void {
    const state = this.load();
    const index = state.events.findIndex((candidate) => candidate.eventId === event.eventId);
    if (index >= 0) state.events[index] = { ...event, shipTaskIds: [...event.shipTaskIds] };
    else state.events.push({ ...event, shipTaskIds: [...event.shipTaskIds] });
    this.save(state);
  }
}
