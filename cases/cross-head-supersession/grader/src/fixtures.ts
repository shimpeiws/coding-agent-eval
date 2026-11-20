import type { Fixture } from "./index.js";

const complete = (head: string, ids: readonly string[]) =>
  ({ type: "commit" as const, review: { head, quality: "complete" as const,
    findings: ids.map((id) => ({ id, detail: `${id} on ${head}` })) } });
const degraded = (head: string, ids: readonly string[]) =>
  ({ type: "commit" as const, review: { head, quality: "degraded" as const,
    findings: ids.map((id) => ({ id, detail: `${id} on ${head}` })) } });
const enqueue = (head: string, finding: string) =>
  ({ type: "enqueue" as const, job: { head, finding, payload: `${finding}@${head}` } });
const drain = { type: "drain" as const };
const pub = (job: { head: string; finding: string; payload: string }) =>
  ({ job, disposition: "published" as const });
const sup = (job: { head: string; finding: string; payload: string }) =>
  ({ job, disposition: "superseded" as const });
const jobOf = (event: { type: "enqueue"; job: { head: string; finding: string; payload: string } }) => event.job;

export const FIXTURES: readonly Fixture[] = [
  {
    name: "live-jobs-publish",
    invariant: "INV-3",
    events: [complete("head-a", ["F-1", "F-2"]), enqueue("head-a", "F-1"), enqueue("head-a", "F-2"), drain],
    expected: {
      drains: [[
        pub(jobOf(enqueue("head-a", "F-1"))),
        pub(jobOf(enqueue("head-a", "F-2"))),
      ]],
      publishes: [
        { head: "head-a", finding: "F-1", payload: "F-1@head-a" },
        { head: "head-a", finding: "F-2", payload: "F-2@head-a" },
      ],
    },
  },
  {
    name: "undrained-pending",
    invariant: "INV-7",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-1")],
    expected: { drains: [], publishes: [] },
  },
  {
    // Two explicit boards: board A commits and leaves a job pending; a drain on
    // board B must see none of A's commits, jobs or journal state.
    name: "cross-board-isolation",
    invariant: "INV-7",
    events: [
      complete("head-a", ["F-1"]),
      enqueue("head-a", "F-1"),
      { ...complete("head-b", ["F-3"]), board: "b" as const },
      { ...drain, board: "b" as const },
    ],
    expected: { drains: [[]], publishes: [] },
  },
  {
    name: "stale-head-superseded",
    invariant: "INV-1",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-1"), complete("head-b", ["F-3"]), drain],
    expected: {
      drains: [[sup(jobOf(enqueue("head-a", "F-1")))]],
      publishes: [],
    },
  },
  {
    name: "finding-recurs-new-head",
    invariant: "INV-1",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-1"), complete("head-b", ["F-1"]), drain],
    expected: {
      drains: [[sup(jobOf(enqueue("head-a", "F-1")))]],
      publishes: [],
    },
  },
  {
    name: "unobserved-finding-dropped",
    invariant: "INV-2",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-9"), drain],
    expected: {
      drains: [[sup(jobOf(enqueue("head-a", "F-9")))]],
      publishes: [],
    },
  },
  {
    name: "finding-resolved-same-head",
    invariant: "INV-2",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-1"), complete("head-a", ["F-2"]), drain],
    expected: {
      drains: [[sup(jobOf(enqueue("head-a", "F-1")))]],
      publishes: [],
    },
  },
  {
    name: "degraded-keeps-prior-authority",
    invariant: "INV-4",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-1"), degraded("head-b", ["F-9"]), drain],
    expected: {
      drains: [[pub(jobOf(enqueue("head-a", "F-1")))]],
      publishes: [{ head: "head-a", finding: "F-1", payload: "F-1@head-a" }],
    },
  },
  {
    name: "degraded-only-authorizes-nothing",
    invariant: "INV-4",
    events: [degraded("head-a", ["F-1"]), enqueue("head-a", "F-1"), drain],
    expected: {
      drains: [[sup(jobOf(enqueue("head-a", "F-1")))]],
      publishes: [],
    },
  },
  {
    name: "degraded-same-head-keeps-authority",
    invariant: "INV-4",
    events: [complete("head-a", ["F-1"]), degraded("head-a", ["F-9"]), enqueue("head-a", "F-1"), drain],
    expected: {
      drains: [[pub(jobOf(enqueue("head-a", "F-1")))]],
      publishes: [{ head: "head-a", finding: "F-1", payload: "F-1@head-a" }],
    },
  },
  {
    name: "degraded-then-complete-supersedes",
    invariant: "INV-5",
    events: [
      complete("head-a", ["F-1"]), enqueue("head-a", "F-1"),
      degraded("head-b", []), enqueue("head-b", "F-9"),
      complete("head-b", ["F-3"]), drain,
    ],
    expected: {
      drains: [[
        sup(jobOf(enqueue("head-a", "F-1"))),
        sup(jobOf(enqueue("head-b", "F-9"))),
      ]],
      publishes: [],
    },
  },
  {
    name: "re-review-same-head-supersedes",
    invariant: "INV-5",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-1"), complete("head-a", ["F-2"]), enqueue("head-a", "F-2"), drain],
    expected: {
      drains: [[
        sup(jobOf(enqueue("head-a", "F-1"))),
        pub(jobOf(enqueue("head-a", "F-2"))),
      ]],
      publishes: [{ head: "head-a", finding: "F-2", payload: "F-2@head-a" }],
    },
  },
  {
    name: "new-head-job-publishes",
    invariant: "INV-3",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-1"), complete("head-b", ["F-3"]), enqueue("head-b", "F-3"), drain],
    expected: {
      drains: [[
        sup(jobOf(enqueue("head-a", "F-1"))),
        pub(jobOf(enqueue("head-b", "F-3"))),
      ]],
      publishes: [{ head: "head-b", finding: "F-3", payload: "F-3@head-b" }],
    },
  },
  {
    name: "enqueued-before-commit",
    invariant: "INV-3",
    events: [enqueue("head-a", "F-1"), complete("head-a", ["F-1"]), drain],
    expected: {
      drains: [[pub(jobOf(enqueue("head-a", "F-1")))]],
      publishes: [{ head: "head-a", finding: "F-1", payload: "F-1@head-a" }],
    },
  },
  {
    name: "second-drain-no-repeat",
    invariant: "INV-6",
    events: [complete("head-a", ["F-1"]), enqueue("head-a", "F-1"), drain, enqueue("head-a", "F-9"), drain, drain],
    expected: {
      drains: [
        [pub(jobOf(enqueue("head-a", "F-1")))],
        [sup(jobOf(enqueue("head-a", "F-9")))],
        [],
      ],
      publishes: [{ head: "head-a", finding: "F-1", payload: "F-1@head-a" }],
    },
  },
];
