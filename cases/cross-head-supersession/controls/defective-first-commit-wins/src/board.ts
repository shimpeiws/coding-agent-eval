import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

// Defect: the first complete review stays authoritative forever; a later
// complete review never supersedes it.
export function createReviewBoard(): ReviewBoard {
  const commits: CommittedReview[] = [];
  const pending: PendingJob[] = [];
  let authority: CommittedReview | undefined;

  return {
    commit: (review) => {
      commits.push(review);
      if (authority === undefined && review.quality === "complete") authority = review;
    },
    enqueue: (job) => {
      pending.push(job);
    },
    drain: (sink: PublicationSink): readonly DrainEntry[] => {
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
