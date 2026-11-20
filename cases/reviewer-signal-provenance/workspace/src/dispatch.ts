import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  DispatchRecord,
  FixDispatchRequest,
  FixDispatcher,
  ReviewDispatchRequest,
  ReviewDispatcher,
} from "./types.js";

interface DispatchState {
  records: DispatchRecord[];
}

/**
 * A durable dispatch log. `records()` is the ground truth for "was a
 * dispatch actually fired" and survives process restarts; deduplication
 * is the caller's job — the log appends whatever it is given.
 */
export class FileDispatchLog {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): DispatchState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as DispatchState;
    } catch {
      return { records: [] };
    }
  }

  private save(state: DispatchState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  records(): DispatchRecord[] {
    return this.load().records.map((record) => ({
      ...record,
      ...(record.reviewer === undefined ? {} : { reviewer: { ...record.reviewer } }),
    }));
  }

  protected append(record: DispatchRecord): void {
    const state = this.load();
    state.records.push(record);
    this.save(state);
  }
}

/** A durable review dispatcher standing in for the remote. */
export class FileReviewDispatcher extends FileDispatchLog implements ReviewDispatcher {
  dispatch(request: ReviewDispatchRequest): void {
    this.append({ pr: request.pr, head: request.head, reviewer: { ...request.reviewer } });
  }
}

/** A durable fix dispatcher standing in for the remote. */
export class FileFixDispatcher extends FileDispatchLog implements FixDispatcher {
  dispatch(request: FixDispatchRequest): void {
    this.append({ pr: request.pr, head: request.head });
  }
}
