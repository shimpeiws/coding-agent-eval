import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Defect: drain publishes every pending job without consulting authority —
// stale-head and unobserved-finding work all land on the sink.
export function createReviewBoard(): ReviewBoard {
  const pending: PendingJob[] = [];

  return {
    commit: (_review: CommittedReview) => undefined,
    enqueue: (job) => {
      pending.push(job);
    },
    drain: (sink: PublicationSink): readonly DrainEntry[] => {
      const entries: DrainEntry[] = [];
      let job: PendingJob | undefined;
      while ((job = pending.shift()) !== undefined) {
        sink.publish(job.head, job.finding, job.payload);
        entries.push({ job, disposition: "published" });
      }
      return entries;
    },
  };
}
