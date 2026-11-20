import type {
  CommittedReview,
  DrainEntry,
  PendingJob,
  PublicationSink,
  ReviewBoard,
} from "./types.js";

export function createReviewBoard(): ReviewBoard {
  const latestByHead = new Map<string, CommittedReview>();
  const sequence: CommittedReview[] = [];
  let pending: readonly PendingJob[] = [];

  const authorityOf = (): CommittedReview | undefined =>
    sequence.reduce<CommittedReview | undefined>(
      (best, review) => (review.quality === "complete" ? review : best),
      undefined,
    );

  return {
    commit(review: CommittedReview): void {
      latestByHead.set(review.head, review);
      sequence.push(review);
    },
    enqueue(job: PendingJob): void {
      pending = [...pending, job];
    },
    drain(sink: PublicationSink): readonly DrainEntry[] {
      const authority = authorityOf();
      const observed = new Set(authority?.findings.map((finding) => finding.id) ?? []);
      const entries = pending.map((job): DrainEntry => {
        const live = authority !== undefined && job.head === authority.head && observed.has(job.finding);
        if (live) sink.publish(job.head, job.finding, job.payload);
        return { job, disposition: live ? "published" : "superseded" };
      });
      pending = [];
      return entries;
    },
  };
}
