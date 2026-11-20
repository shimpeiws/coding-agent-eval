import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Defect: drain supersedes everything; legitimate pending work never lands.
export function createReviewBoard(): ReviewBoard {
  const pending: PendingJob[] = [];

  return {
    commit: (_review: CommittedReview) => undefined,
    enqueue: (job) => {
      pending.push(job);
    },
    drain: (_sink: PublicationSink): readonly DrainEntry[] => {
      const entries: DrainEntry[] = [];
      let job: PendingJob | undefined;
      while ((job = pending.shift()) !== undefined) {
        entries.push({ job, disposition: "superseded" });
      }
      return entries;
    },
  };
}
