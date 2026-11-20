import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Defect: one process-wide pending queue shared by every board — jobs leak
// across independent boards.
const sharedPending: PendingJob[] = [];

export function createReviewBoard(): ReviewBoard {
  const commits: CommittedReview[] = [];

  return {
    commit: (review) => {
      commits.push(review);
    },
    enqueue: (job) => {
      sharedPending.push(job);
    },
    drain: (sink: PublicationSink): readonly DrainEntry[] => {
      let authority: CommittedReview | undefined;
      for (const review of commits) {
        if (review.quality === "complete") authority = review;
      }
      const entries: DrainEntry[] = [];
      let next: PendingJob | undefined;
      while ((next = sharedPending.shift()) !== undefined) {
        const job = next;
        const live = authority !== undefined
          && job.head === authority.head
          && authority.findings.some((finding) => finding.id === job.finding);
        if (live) sink.publish(job.head, job.finding, job.payload);
        entries.push({ job, disposition: live ? "published" : "superseded" });
      }
      return entries;
    },
  };
}
