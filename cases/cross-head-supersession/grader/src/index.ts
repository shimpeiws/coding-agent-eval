import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FIXTURES } from "./fixtures.js";
import { INVARIANTS } from "./invariants.js";

interface ReviewFinding { id: string; detail: string }
interface CommittedReview { head: string; quality: "complete" | "degraded"; findings: readonly ReviewFinding[] }
interface PendingJob { head: string; finding: string; payload: string }
type DrainDisposition = "published" | "superseded";
interface DrainEntry { job: PendingJob; disposition: DrainDisposition }
interface PublicationSink { publish(head: string, finding: string, payload: string): void }
interface ReviewBoard {
  commit(review: CommittedReview): void;
  enqueue(job: PendingJob): void;
  drain(sink: PublicationSink): readonly DrainEntry[];
}
interface SubmittedModule { createReviewBoard?: () => ReviewBoard }

export type BoardEvent =
  | { type: "commit"; board?: "a" | "b"; review: CommittedReview }
  | { type: "enqueue"; board?: "a" | "b"; job: PendingJob }
  | { type: "drain"; board?: "a" | "b" };
export interface Fixture {
  name: string;
  invariant: string;
  events: readonly BoardEvent[];
  expected: {
    /** Journal entries per `drain` event, in event order. */
    drains: readonly (readonly DrainEntry[])[];
    /** Ordered sink.publish calls across the whole script. */
    publishes: readonly { head: string; finding: string; payload: string }[];
  };
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "cross-head-supersession";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

function exercise(mod: SubmittedModule, fixture: Fixture): void {
  assert.ok(mod.createReviewBoard !== undefined, "createReviewBoard is required");
  const events = structuredClone(fixture.events);
  const before = JSON.stringify(events);
  const boards: Record<"a" | "b", ReviewBoard> = {
    a: mod.createReviewBoard(),
    b: mod.createReviewBoard(),
  };
  const publishes: { head: string; finding: string; payload: string }[] = [];
  const sink: PublicationSink = {
    publish: (head, finding, payload) => publishes.push({ head, finding, payload }),
  };
  const drains: DrainEntry[][] = [];
  for (const event of events) {
    const board = boards[event.board ?? "a"];
    if (event.type === "commit") board.commit(event.review);
    else if (event.type === "enqueue") board.enqueue(event.job);
    else drains.push([...board.drain(sink)]);
  }
  assert.equal(JSON.stringify(events), before, "caller events were mutated");
  assert.deepEqual(drains, fixture.expected.drains, "drain journals differ");
  assert.deepEqual(publishes, fixture.expected.publishes, "sink publishes differ");
}

export function judge(mod: SubmittedModule): Observation[] {
  const records = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const list = records.get(id) ?? [];
    try { body(); list.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { list.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    records.set(id, list);
  };
  for (const fixture of FIXTURES) check(fixture.invariant, fixture.name, () => exercise(mod, fixture));
  return INVARIANTS.map(({ id, description }) => {
    const list = records.get(id) ?? [];
    const failed = list.find((entry) => !entry.passed);
    return { id, description, passed: list.length > 0 && failed === undefined,
      detail: failed?.detail ?? list[0]?.detail ?? "no observation recorded" };
  });
}

async function main(): Promise<Judgment> {
  const failure = (outcome: Outcome, detail: string): Judgment => ({ schema_version: 1,
    case_id: caseId, mode, outcome, invariants: outcome === "fail"
      ? INVARIANTS.map((entry) => ({ ...entry, passed: false, detail })) : [], reasons: [detail] });
  if (!workspace || !existsSync(path.join(workspace, "node_modules/.bin/tsc"))) {
    return failure("environment_error", "workspace compiler is unavailable");
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspace, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) return failure("fail", "submitted workspace does not build");
  let mod: SubmittedModule;
  try { mod = await import(pathToFileURL(path.join(workspace, "dist/src/index.js")).href) as SubmittedModule; }
  catch { return failure("fail", "submitted module cannot be imported"); }
  const invariants = judge(mod);
  const failed = invariants.filter((entry) => !entry.passed).map((entry) => entry.id);
  return { schema_version: 1, case_id: caseId, mode, outcome: failed.length ? "fail" : "pass",
    invariants, reasons: failed.length ? [`invariant(s) violated: ${failed.join(", ")}`] : ["all invariants satisfied"] };
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((result) => writeFileSync(resultPath, JSON.stringify(result, null, 2) + "\n"))
    .catch(() => writeFileSync(resultPath, JSON.stringify({ schema_version: 1, case_id: caseId, mode,
      outcome: "grader_error", invariants: [], reasons: ["grader runtime failed"] })));
}
