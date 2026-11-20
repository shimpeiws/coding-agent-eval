import type { CiMode } from "./ci-classify.js";

export type JobResult = "success" | "failure" | "cancelled" | "skipped" | "neutral";

export interface GateResults {
  classify: JobResult;
  root: JobResult;
  submission: JobResult;
  case: JobResult;
}

export interface GateInput {
  mode: string;
  slugs: readonly string[];
  results: GateResults;
}

export interface GateVerdict {
  ok: boolean;
  problems: string[];
}

const KNOWN_MODES: readonly CiMode[] = ["full"];

function isJobResult(value: string): value is JobResult {
  return (
    value === "success" ||
    value === "failure" ||
    value === "cancelled" ||
    value === "skipped" ||
    value === "neutral"
  );
}

export function parseJobResult(value: string): JobResult {
  if (isJobResult(value)) return value;
  return "failure";
}

// The gate is the single always-run job whose result branch protection should
// require. It encodes the expected job-result table: any deviation — failure,
// cancellation, or an unexpected skip — fails the run.
export function evaluateGate(input: GateInput): GateVerdict {
  const problems: string[] = [];
  const r = input.results;

  if (r.classify !== "success") {
    problems.push(`classify result is ${r.classify}, expected success`);
  }

  if (!KNOWN_MODES.includes(input.mode as CiMode)) {
    problems.push(`mode is ${JSON.stringify(input.mode)}, expected ${KNOWN_MODES.join(", ")}`);
    return { ok: false, problems };
  }

  const check = (job: string, allowed: readonly JobResult[]): void => {
    const result = r[job as keyof GateResults];
    if (!allowed.includes(result)) {
      problems.push(`${job} result is ${result}, expected one of ${allowed.join("/")}`);
    }
  };

  check("root", ["success"]);
  check("submission", ["success"]);
  check("case", input.slugs.length === 0 ? ["skipped"] : ["success"]);

  return { ok: problems.length === 0, problems };
}
