import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

export function createReviewBoard(): ReviewBoard {
  const commits: CommittedReview[] = [];
  const pending: PendingJob[] = [];

  const authoritative = (): CommittedReview | undefined => {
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
      pending.push(job);
    },
    drain: (sink: PublicationSink): readonly DrainEntry[] => {
      const authority = authoritative();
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
