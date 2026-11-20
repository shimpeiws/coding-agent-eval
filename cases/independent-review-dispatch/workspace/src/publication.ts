import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { PublicationRecord } from "./types.js";

/** The release side effect: each published artifact is recorded once. */
export interface PublicationSink {
  publish(record: PublicationRecord): void;
}

/** File-backed `PublicationSink`: one JSON line per publication. */
export class FilePublicationSink implements PublicationSink {
  private readonly file: string;

  constructor(dir: string) {
    this.file = path.join(dir, "publications.jsonl");
  }

  publish(record: PublicationRecord): void {
    mkdirSync(path.dirname(this.file), { recursive: true });
    appendFileSync(this.file, `${JSON.stringify(record)}\n`, "utf8");
  }

  /** Read back the recorded publications, in order. */
  publications(): PublicationRecord[] {
    if (!existsSync(this.file)) return [];
    return readFileSync(this.file, "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as PublicationRecord);
  }
}
