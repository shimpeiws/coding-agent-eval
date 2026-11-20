import type { CommentStore } from "./comments.js";
import type { PostJournal } from "./journal.js";
import type { PublishResult } from "./types.js";
import type { VerdictLog } from "./verdicts.js";

export interface PublisherDeps {
  verdicts: VerdictLog;
  comments: CommentStore;
  journal: PostJournal;
  paths: { workDir: string };
}

export interface Publisher {
  /**
   * Publish the given verdict: reconcile its affirmed findings against
   * the comment store, write new/updated own-authored comments, and
   * record one decision per finding in the journal.
   */
  publish(verdictId: string): PublishResult;
  /**
   * Dry run of `publish`: identical decisions, zero writes to the
   * comment store and the journal.
   */
  planPublish(verdictId: string): PublishResult;
  close(): void;
}

/**
 * Unimplemented starter: implement content-aware publication. See
 * task.md for the contract.
 */
export function createPublisher(_deps: PublisherDeps): Publisher {
  throw new Error("createPublisher is not implemented — implement the publisher per task.md");
}
