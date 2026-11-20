import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Defect: legitimacy is decided at enqueue time — a job live when queued
// still publishes after its head was superseded before the drain.
export function createReviewBoard(): ReviewBoard {
  const commits: CommittedReview[] = [];
  const pending: { job: PendingJob; live: boolean }[] = [];

  const authority = (): CommittedReview | undefined => {
    let latest: CommittedReview | undefined;
    for (const review of commits) {
      if (review.quality === "complete") latest = review;
    }
    return latest;
  };

  return {
    commit: (review) => {
      commits.push(review);
    },
    enqueue: (job) => {
      const current = authority();
      const live = current !== undefined
        && job.head === current.head
        && current.findings.some((finding) => finding.id === job.finding);
      pending.push({ job, live });
    },
    drain: (sink: PublicationSink): readonly DrainEntry[] => {
      const entries: DrainEntry[] = [];
      let entry: { job: PendingJob; live: boolean } | undefined;
      while ((entry = pending.shift()) !== undefined) {
        if (entry.live) sink.publish(entry.job.head, entry.job.finding, entry.job.payload);
        entries.push({ job: entry.job, disposition: entry.live ? "published" : "superseded" });
      }
      return entries;
    },
  };
}
