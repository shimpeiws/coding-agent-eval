import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PublicationIntent } from "./types.js";

export interface PublishRequest {
  /**
   * Stable caller-supplied identity for the publication. The remote stores
   * it verbatim and echoes it in `list()`, so a restart can reconcile what
   * already landed even when the remote-assigned id was never persisted
   * locally.
   */
  key: string;
  intent: PublicationIntent;
}

export interface PublishResponse {
  id: string;
  seq: number;
  status: number;
  requestId: string;
  remaining: number;
}

/** What `list()` re-serves. Original response fields are not re-servable. */
export interface RemotePublication {
  id: string;
  seq: number;
  key: string;
  intent: PublicationIntent;
}

export interface RemoteClient {
  publish(request: PublishRequest): PublishResponse;
  list(): RemotePublication[];
}

export class RemoteError extends Error {
  constructor(
    message: string,
    /** true = the request will never succeed; false = retry may succeed. */
    readonly permanent: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = "RemoteError";
  }
}

interface RemoteState {
  nextSeq: number;
  publications: Array<PublishResponse & { key: string; intent: PublicationIntent }>;
}

/**
 * A controllable fake remote. Its state lives in `dir/state.json` and
 * survives process restarts. Failure injection is per instance:
 * `failNext(n)` makes the next n publishes throw a transient error and
 * `refuseAll()` makes every publish throw a permanent one until `heal()`.
 * The remote does not deduplicate: publishing the same key twice lands a
 * second row.
 */
export class FakeRemote implements RemoteClient {
  private transientFailures = 0;
  private refusing = false;

  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RemoteState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RemoteState;
    } catch {
      return { nextSeq: 1, publications: [] };
    }
  }

  private save(state: RemoteState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  failNext(count: number): void {
    this.transientFailures += count;
  }

  refuseAll(): void {
    this.refusing = true;
  }

  heal(): void {
    this.transientFailures = 0;
    this.refusing = false;
  }

  publish(request: PublishRequest): PublishResponse {
    if (this.refusing) {
      throw new RemoteError("remote permanently refused the publication", true, 403);
    }
    if (this.transientFailures > 0) {
      this.transientFailures -= 1;
      throw new RemoteError("remote temporarily unavailable", false, 503);
    }
    const state = this.load();
    const seq = state.nextSeq;
    const response = {
      id: `pub-${seq}`,
      seq,
      status: 201,
      requestId: `req-${seq}`,
      remaining: Math.max(0, 5000 - seq),
    };
    state.nextSeq = seq + 1;
    state.publications.push({ ...response, key: request.key, intent: request.intent });
    this.save(state);
    return response;
  }

  list(): RemotePublication[] {
    return this.load().publications.map(({ id, seq, key, intent }) => ({ id, seq, key, intent }));
  }

  /** Raw state for the test harness; not part of the remote contract. */
  publications(): Array<PublishResponse & { key: string; intent: PublicationIntent }> {
    return this.load().publications;
  }
}

export function remoteStateExists(dir: string): boolean {
  return existsSync(path.join(dir, "state.json"));
}
