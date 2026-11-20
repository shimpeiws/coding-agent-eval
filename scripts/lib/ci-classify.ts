export type CiMode = "full";

const CASE_TEST_RE = /^scripts\/lib\/([a-z0-9-]+)\.test\.ts$/;
const CASE_PATH_RE = /^cases\/([^/]+)/;
const SHARED_TOOLING_RES: readonly RegExp[] = [
  /^(scripts\/|runner\/|templates\/)/,
  /^(package(-lock)?\.json|tsconfig[^/]*\.json)$/,
];

// Per-commit enumeration exists to catch transient changes inside multi-commit
// ranges. Beyond this many commits the range is treated as unfetchable for
// classification purposes and the caller falls back to full CI.
export const MAX_RANGE_COMMITS = 1000;

// Parses `git diff --name-status -M -z` / `git log --name-status -M -z` output.
// Record grammar: STATUS NUL path NUL, where R* and C* statuses carry two
// paths (source then destination). Any deviation throws so the caller can
// fall back to full CI instead of silently narrowing the path set.
export function parseNameStatusZ(raw: string): string[] {
  const fields = raw.split("\0");
  const paths: string[] = [];
  let i = 0;
  while (i < fields.length) {
    const status = fields[i];
    i += 1;
    if (status === undefined || status === "") continue;
    if (!/^[A-Z]/.test(status)) {
      throw new Error(`unparseable name-status field: ${JSON.stringify(status)}`);
    }
    const arity = status.startsWith("R") || status.startsWith("C") ? 2 : 1;
    for (let n = 0; n < arity; n++) {
      const p = fields[i];
      i += 1;
      if (p === undefined || p === "") {
        throw new Error(`truncated name-status record for status ${status}`);
      }
      paths.push(p);
    }
  }
  return paths;
}

// Ports the previous changes-job bash decision table for pull requests:
// shared tooling selects every case, per-case regression tests delegate to
// the matrix, and scoped candidates are limited to existing case directories.
export function planSlugs(
  paths: readonly string[],
  allSlugs: readonly string[],
  isPullRequest: boolean,
): string[] {
  if (!isPullRequest) return [...allSlugs];
  const caseTestSlugs = new Set<string>();
  const nonTest: string[] = [];
  for (const p of paths) {
    const m = CASE_TEST_RE.exec(p);
    if (m?.[1] !== undefined) {
      caseTestSlugs.add(m[1]);
    } else {
      nonTest.push(p);
    }
  }
  if (nonTest.some((p) => SHARED_TOOLING_RES.some((re) => re.test(p)))) {
    return [...allSlugs];
  }
  const all = new Set(allSlugs);
  const candidates = new Set<string>();
  for (const p of nonTest) {
    const m = CASE_PATH_RE.exec(p);
    if (m?.[1] !== undefined) candidates.add(m[1]);
  }
  for (const s of caseTestSlugs) candidates.add(s);
  return [...candidates].filter((s) => all.has(s)).sort();
}

export type GitRunner = (args: readonly string[]) => string;

export interface ChangeRequest {
  eventName: string;
  baseRef: string;
  before: string;
  after: string;
}

export interface ChangePlan {
  mode: CiMode;
  slugs: string[];
  pathCount: number;
  detail: string;
}

export interface NormalizedPlan {
  mode: CiMode;
  slugs: string[];
  detail: string;
}

const KNOWN_MODES: readonly CiMode[] = ["full"];

// Boundary validation for classifier output. Mode and slugs are validated
// atomically: an unrecognized or missing mode resolves to full CI with every
// case slug — it must never inherit a slug list parsed from the same broken
// payload, or the case matrix could be silently narrowed.
export function normalizePlan(raw: unknown, allSlugs: readonly string[]): NormalizedPlan {
  const fallback = (detail: string): NormalizedPlan => ({
    mode: "full",
    slugs: [...allSlugs],
    detail: `fallback: ${detail}`,
  });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return fallback("classifier output is not a JSON object");
  }
  const o = raw as Record<string, unknown>;
  const mode = o.mode;
  const detail = typeof o.detail === "string" ? o.detail : "";
  if (typeof mode !== "string" || !KNOWN_MODES.includes(mode as CiMode)) {
    return fallback(`classifier mode ${JSON.stringify(mode)} is not recognized`);
  }
  const slugs = o.slugs;
  if (!Array.isArray(slugs) || !slugs.every((s) => typeof s === "string")) {
    return fallback("classifier slugs is not a string array");
  }
  return { mode: "full", slugs: [...(slugs as string[])], detail };
}

function mustCommit(git: GitRunner, ref: string): void {
  git(["cat-file", "-e", `${ref}^{commit}`]);
}

function collectRangePaths(git: GitRunner, diffArgs: readonly string[], logRange: string): string[] {
  const net = parseNameStatusZ(git(["diff", "--name-status", "-M", "-z", ...diffArgs]));
  const count = Number.parseInt(git(["rev-list", "--count", logRange]).trim(), 10);
  if (!Number.isFinite(count) || count < 0) {
    throw new Error(`could not count commits in range ${logRange}`);
  }
  const perCommit = parseNameStatusZ(
    git(["log", "--no-merges", "--name-status", "-M", "-z", "--format=", logRange]),
  );
  return [...new Set([...net, ...perCommit])].sort();
}

function collectPullRequestPaths(git: GitRunner, baseRef: string): string[] {
  const remoteRef = `origin/${baseRef}`;
  try {
    git(["rev-parse", "--verify", "--quiet", `${remoteRef}^{commit}`]);
  } catch {
    git([
      "fetch",
      "--no-tags",
      "origin",
      `+refs/heads/${baseRef}:refs/remotes/origin/${baseRef}`,
    ]);
    git(["rev-parse", "--verify", "--quiet", `${remoteRef}^{commit}`]);
  }
  const mergeBase = git(["merge-base", remoteRef, "HEAD"]).trim();
  if (mergeBase === "") throw new Error(`no merge base between ${remoteRef} and HEAD`);
  return collectRangePaths(git, [mergeBase, "HEAD"], `${mergeBase}..HEAD`);
}

function collectPushPaths(git: GitRunner, before: string, after: string): string[] {
  if (before === "" || /^0+$/.test(before)) {
    throw new Error("push event has no usable before SHA");
  }
  try {
    mustCommit(git, before);
  } catch {
    git(["fetch", "--no-tags", "--depth=1", "origin", before]);
    mustCommit(git, before);
  }
  mustCommit(git, after);
  return collectRangePaths(git, [before, after], `${before}..${after}`);
}

export function planChanges(
  git: GitRunner,
  req: ChangeRequest,
  allSlugs: readonly string[],
): ChangePlan {
  const fallback = (detail: string): ChangePlan => ({
    mode: "full",
    slugs: [...allSlugs],
    pathCount: 0,
    detail: `fallback: ${detail}`,
  });
  try {
    if (req.eventName === "workflow_dispatch" || req.eventName === "schedule") {
      return { mode: "full", slugs: [...allSlugs], pathCount: 0, detail: req.eventName };
    }
    const paths =
      req.eventName === "pull_request"
        ? collectPullRequestPaths(git, req.baseRef)
        : req.eventName === "push"
          ? collectPushPaths(git, req.before, req.after)
          : (() => {
              throw new Error(`unsupported event ${req.eventName}`);
            })();
    const slugs = planSlugs(paths, allSlugs, req.eventName === "pull_request");
    return { mode: "full", slugs, pathCount: paths.length, detail: `full over ${paths.length} path(s)` };
  } catch (err) {
    return fallback(err instanceof Error ? err.message : String(err));
  }
}
