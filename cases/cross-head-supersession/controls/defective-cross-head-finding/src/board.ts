import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Defect: a job is live whenever *any* complete review observed its finding —
// the job's own head is never checked, so stale-head work lands.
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
      const observed = new Set<string>();
      for (const review of commits) {
        if (review.quality === "complete") {
          for (const finding of review.findings) observed.add(finding.id);
        }
      }
      const entries: DrainEntry[] = [];
      let job: PendingJob | undefined;
      while ((job = pending.shift()) !== undefined) {
        const live = observed.has(job.finding);
        if (live) sink.publish(job.head, job.finding, job.payload);
        entries.push({ job, disposition: live ? "published" : "superseded" });
      }
      return entries;
    },
  };
}
