import type { HeadSha, FindingId, PublicationSink } from "./types.js";

/** Deterministic in-memory publication sink for tests and local use. */
export class MemorySink implements PublicationSink {
  readonly published: readonly { head: HeadSha; finding: FindingId; payload: string }[] = [];

  publish(head: HeadSha, finding: FindingId, payload: string): void {
    (this.published as { head: HeadSha; finding: FindingId; payload: string }[]).push({ head, finding, payload });
  }
}
