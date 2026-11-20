import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Defect: only published jobs are consumed; superseded jobs linger and are
// journaled again — and republished if authority later matches.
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
      let authority: CommittedReview | undefined;
      for (const review of commits) {
        if (review.quality === "complete") authority = review;
      }
      const entries: DrainEntry[] = [];
      for (const job of [...pending]) {
        const live = authority !== undefined
          && job.head === authority.head
          && authority.findings.some((finding) => finding.id === job.finding);
        if (live) {
          sink.publish(job.head, job.finding, job.payload);
          pending.splice(pending.indexOf(job), 1);
          entries.push({ job, disposition: "published" });
        } else {
          entries.push({ job, disposition: "superseded" });
        }
      }
      return entries;
    },
  };
}
