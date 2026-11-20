import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { normalizePlan, planChanges, type GitRunner } from "./lib/ci-classify.js";
import { repoRoot } from "./lib/paths.js";

function git(args: readonly string[]): string {
  return execFileSync("git", [...args], {
    cwd: repoRoot(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function listCaseSlugs(): string[] {
  const dir = path.join(repoRoot(), "cases");
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

const gitRunner: GitRunner = git;

// `ci-classify.js normalize` reads a raw classifier JSON payload on stdin and
// emits the boundary-validated plan on stdout. ALL_SLUGS is a JSON array of
// every case slug. Malformed input exits nonzero so the workflow falls back.
if (process.argv[2] === "normalize") {
  const raw: unknown = JSON.parse(readFileSync(0, "utf8"));
  const all = JSON.parse(process.env.ALL_SLUGS ?? "[]") as unknown;
  const allSlugs = Array.isArray(all) ? all.filter((s): s is string => typeof s === "string") : [];
  process.stdout.write(`${JSON.stringify(normalizePlan(raw, allSlugs))}\n`);
} else {
  const plan = planChanges(
    gitRunner,
    {
      eventName: process.env.EVENT_NAME ?? "",
      baseRef: process.env.BASE_REF ?? "",
      before: process.env.BEFORE ?? "",
      after: process.env.AFTER ?? "",
    },
    listCaseSlugs(),
  );

  process.stdout.write(`${JSON.stringify(plan)}\n`);
}
