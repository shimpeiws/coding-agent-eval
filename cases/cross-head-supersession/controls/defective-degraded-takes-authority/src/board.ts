import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Defect: the latest commit of any quality is authoritative, so a degraded
// review silently erases the previous authoritative findings.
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
      const authority = commits.at(-1);
      const entries: DrainEntry[] = [];
      let next: PendingJob | undefined;
      while ((next = pending.shift()) !== undefined) {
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
