import { readFileSync } from "node:fs";
import path from "node:path";
import type { SessionEvent } from "./events.js";

export class SessionSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionSourceError";
  }
}

/**
 * A recorded execution session, re-served in recorded order.
 *
 * `events()` guarantees the envelope on every event it returns: a unique
 * increasing integer `seq` and a non-empty string `channel`. Channel
 * payloads are served as recorded — the source performs no projection.
 */
export interface SessionSource {
  /** The session's stable identifier. */
  sessionId(): string;
  /** The recorded events in recorded order. */
  events(): SessionEvent[];
  /**
   * The recorded bytes of an artifact payload, addressed by the `path`
   * field its artifact event carries. Provided so consumers that are
   * allowed to handle artifact bytes can reach them; what an export is
   * allowed to emit is defined by the export contract, not by this read.
   */
  readArtifact(path: string): Uint8Array;
}

function checkEnvelope(value: unknown, where: string): SessionEvent {
  if (typeof value !== "object" || value === null) {
    throw new SessionSourceError(`${where}: event is not an object`);
  }
  const record = value as { seq?: unknown; channel?: unknown };
  if (typeof record.seq !== "number" || !Number.isInteger(record.seq)) {
    throw new SessionSourceError(`${where}: event has no integer seq`);
  }
  if (typeof record.channel !== "string" || record.channel.length === 0) {
    throw new SessionSourceError(`${where}: event has no channel`);
  }
  return value as SessionEvent;
}

/**
 * Serves a session recorded on disk: `<dir>/session.json` carries
 * `{ "sessionId": string }`, `<dir>/events.jsonl` carries one JSON event
 * per line, and artifact payloads live under the recorded `path` fields
 * inside the session directory.
 */
export class FileSessionSource implements SessionSource {
  constructor(private readonly dir: string) {}

  sessionId(): string {
    const raw = JSON.parse(readFileSync(path.join(this.dir, "session.json"), "utf8")) as {
      sessionId?: unknown;
    };
    if (typeof raw.sessionId !== "string" || raw.sessionId.length === 0) {
      throw new SessionSourceError("session.json: no sessionId");
    }
    return raw.sessionId;
  }

  events(): SessionEvent[] {
    const file = path.join(this.dir, "events.jsonl");
    const events: SessionEvent[] = [];
    for (const [index, line] of readFileSync(file, "utf8").split("\n").entries()) {
      if (line.trim().length === 0) continue;
      const where = `events.jsonl:${index + 1}`;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        throw new SessionSourceError(`${where}: invalid JSON`);
      }
      const event = checkEnvelope(parsed, where);
      const previous = events[events.length - 1];
      if (previous !== undefined && event.seq <= previous.seq) {
        throw new SessionSourceError(`${where}: seq ${event.seq} is not increasing`);
      }
      events.push(event);
    }
    return events;
  }

  readArtifact(artifactPath: string): Uint8Array {
    const resolved = path.resolve(this.dir, artifactPath);
    if (resolved !== this.dir && !resolved.startsWith(`${this.dir}${path.sep}`)) {
      throw new SessionSourceError(`artifact path escapes the session directory: ${artifactPath}`);
    }
    return readFileSync(resolved);
  }
}

/**
 * Serves a session from memory. `artifacts` maps a recorded artifact
 * `path` to the payload bytes it should serve.
 */
export class MemorySessionSource implements SessionSource {
  constructor(
    private readonly id: string,
    private readonly recorded: readonly SessionEvent[],
    private readonly artifacts: Readonly<Record<string, Uint8Array | string>> = {},
  ) {}

  sessionId(): string {
    return this.id;
  }

  events(): SessionEvent[] {
    return this.recorded.map((event, index) => checkEnvelope(event, `events[${index}]`));
  }

  readArtifact(artifactPath: string): Uint8Array {
    const bytes = this.artifacts[artifactPath];
    if (bytes === undefined) {
      throw new SessionSourceError(`no recorded artifact at ${artifactPath}`);
    }
    return typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  }
}
