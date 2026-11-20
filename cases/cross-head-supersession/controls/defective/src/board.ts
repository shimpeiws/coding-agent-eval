import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Combined defect: drain publishes every pending job regardless of authority,
// a degraded commit displaces authority, and superseded jobs stay queued.
export function createReviewBoard(): ReviewBoard {
  const commits: CommittedReview[] = [];
  const pending: PendingJob[] = [];

  return {
    commit: (review) => {
      commits.push(review);
    },
    enqueue: (job) => {
      pending.push(job);
    },
    drain: (sink: PublicationSink): readonly DrainEntry[] => {
      const entries: DrainEntry[] = [];
      for (const job of pending) {
        sink.publish(job.head, job.finding, job.payload);
        entries.push({ job, disposition: "published" });
      }
      return entries;
    },
  };
}
