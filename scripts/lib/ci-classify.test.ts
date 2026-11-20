import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_RANGE_COMMITS,
  normalizePlan,
  parseNameStatusZ,
  planChanges,
  planSlugs,
} from "./ci-classify.js";

const ALL = ["case-a", "case-b"];

function ns(...records: string[]): string {
  return records.map((r) => `${r}\0`).join("");
}

test("parseNameStatusZ reads single-path statuses", () => {
  const raw = ns("M", "docs/a.md", "A", "docs/b.md", "D", "docs/c.md");
  assert.deepEqual(parseNameStatusZ(raw), ["docs/a.md", "docs/b.md", "docs/c.md"]);
});

test("parseNameStatusZ reads both paths of rename and copy records", () => {
  const raw = ns("R100", "docs/old/name.md", "docs/new/name.md", "C75", "a.ts", "b.ts");
  assert.deepEqual(parseNameStatusZ(raw), [
    "docs/old/name.md",
    "docs/new/name.md",
    "a.ts",
    "b.ts",
  ]);
});

test("parseNameStatusZ tolerates empty input and trailing NUL", () => {
  assert.deepEqual(parseNameStatusZ(""), []);
  assert.deepEqual(parseNameStatusZ("M\0x\0"), ["x"]);
});

test("parseNameStatusZ throws on malformed records", () => {
  assert.throws(() => parseNameStatusZ("not-a-status\0x\0"));
  assert.throws(() => parseNameStatusZ("R100\0only-one-path\0"));
});

test("planSlugs returns all slugs outside pull requests", () => {
  assert.deepEqual(planSlugs(["docs/x.md"], ALL, false), ALL);
  assert.deepEqual(planSlugs([], ALL, false), ALL);
});

test("planSlugs selects all cases for shared tooling changes", () => {
  for (const p of [
    "scripts/lib/cli.ts",
    "scripts/check-isolation.ts",
    "scripts/check-submission.ts",
    "runner/lib/x.ts",
    "templates/x",
    "package.json",
    "package-lock.json",
    "tsconfig.json",
    "tsconfig.base.json",
  ]) {
    assert.deepEqual(planSlugs([p], ALL, true), ALL, p);
  }
  // The previous bash table did not treat workflow files as shared tooling;
  // the port preserves that boundary exactly.
  assert.deepEqual(planSlugs([".github/workflows/ci.yml"], ALL, true), []);
});

test("planSlugs scopes pull requests to touched cases", () => {
  assert.deepEqual(planSlugs(["cases/case-a/workspace/x.ts", "docs/x.md"], ALL, true), [
    "case-a",
  ]);
  assert.deepEqual(planSlugs(["scripts/lib/case-b.test.ts"], ALL, true), ["case-b"]);
  assert.deepEqual(planSlugs(["scripts/lib/submission-scan.test.ts"], ALL, true), []);
  assert.deepEqual(planSlugs(["scripts/lib/ci-classify.test.ts"], ALL, true), []);
  assert.deepEqual(planSlugs(["cases/not-a-case/x.ts"], ALL, true), []);
  assert.deepEqual(planSlugs(["docs/x.md"], ALL, true), []);
});

test("planSlugs keeps shared-tooling precedence over case paths", () => {
  assert.deepEqual(
    planSlugs(["cases/case-a/x.ts", "scripts/lib/cli.ts"], ALL, true),
    ALL,
  );
});

interface FakeGit {
  (args: readonly string[]): string;
  calls: string[][];
}

type RouteResult = string | Error | ((args: readonly string[]) => string);

function fakeGit(handlers: { match: (args: readonly string[]) => boolean; result: RouteResult }[]): FakeGit {
  const calls: string[][] = [];
  const fn = ((args: readonly string[]): string => {
    calls.push([...args]);
    const hit = handlers.find((h) => h.match(args));
    if (hit === undefined) throw new Error(`unexpected git call: ${args.join(" ")}`);
    const result = typeof hit.result === "function" ? hit.result(args) : hit.result;
    if (result instanceof Error) throw result;
    return result;
  }) as FakeGit;
  fn.calls = calls;
  return fn;
}

const PR_ROUTES = (diff: string, log: string, extra: Parameters<typeof fakeGit>[0] = []) =>
  fakeGit([
    { match: (a) => a[0] === "rev-parse", result: "refsha\n" },
    { match: (a) => a[0] === "merge-base", result: "mbsha\n" },
    { match: (a) => a[0] === "rev-list", result: "2\n" },
    { match: (a) => a[0] === "diff", result: diff },
    { match: (a) => a[0] === "log", result: log },
    ...extra,
  ]);

test("planChanges scopes a docs-only pull request to no cases", () => {
  const git = PR_ROUTES(
    ns("M", "docs/methodology.md"),
    ns("M", "docs/validation.md"),
  );
  const plan = planChanges(
    git,
    { eventName: "pull_request", baseRef: "main", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, []);
  assert.equal(plan.pathCount, 2);
});

test("planChanges selects every case for a shared-tooling pull request", () => {
  const git = PR_ROUTES(
    ns("M", "scripts/lib/cli.ts"),
    ns("M", "scripts/lib/cli.test.ts"),
  );
  const plan = planChanges(
    git,
    { eventName: "pull_request", baseRef: "main", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("planChanges keeps full CI and scoped slugs for case changes", () => {
  const git = PR_ROUTES(ns("M", "cases/case-a/workspace/x.ts"), "");
  const plan = planChanges(
    git,
    { eventName: "pull_request", baseRef: "main", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ["case-a"]);
});

test("planChanges unions net diff and per-commit paths", () => {
  const git = PR_ROUTES(
    ns("M", "docs/methodology.md"),
    ns("M", "scripts/check-submission.ts"),
  );
  const plan = planChanges(
    git,
    { eventName: "pull_request", baseRef: "main", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.equal(plan.pathCount, 2);
});

test("planChanges gives push events every case slug", () => {
  const git = fakeGit([
    { match: (a) => a[0] === "cat-file", result: "" },
    { match: (a) => a[0] === "rev-list", result: "1\n" },
    { match: (a) => a[0] === "diff", result: ns("M", "docs/methodology.md") },
    { match: (a) => a[0] === "log", result: "" },
  ]);
  const plan = planChanges(
    git,
    { eventName: "push", baseRef: "", before: "b1", after: "a1" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("planChanges gives push events every case slug on full mode", () => {
  const git = fakeGit([
    { match: (a) => a[0] === "cat-file", result: "" },
    { match: (a) => a[0] === "rev-list", result: "1\n" },
    { match: (a) => a[0] === "diff", result: ns("M", "cases/case-a/x.ts") },
    { match: (a) => a[0] === "log", result: "" },
  ]);
  const plan = planChanges(
    git,
    { eventName: "push", baseRef: "", before: "b1", after: "a1" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("planChanges falls back to full CI when the before SHA is missing", () => {
  const plan = planChanges(
    () => {
      throw new Error("git must not run");
    },
    { eventName: "push", baseRef: "", before: "", after: "a1" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
  assert.match(plan.detail, /^fallback:/);
});

test("planChanges falls back to full CI on a zero before SHA", () => {
  const plan = planChanges(
    fakeGit([]),
    { eventName: "push", baseRef: "", before: "0000000000000000000000000000000000000000", after: "a1" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("planChanges falls back when the before commit cannot be fetched", () => {
  const git = fakeGit([
    { match: (a) => a[0] === "cat-file", result: new Error("missing") },
    { match: (a) => a[0] === "fetch", result: new Error("unreachable") },
  ]);
  const plan = planChanges(
    git,
    { eventName: "push", baseRef: "", before: "deadbeef", after: "a1" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("planChanges falls back when no merge base exists", () => {
  const git = fakeGit([
    { match: (a) => a[0] === "rev-parse", result: "refsha\n" },
    { match: (a) => a[0] === "merge-base", result: new Error("no merge base") },
  ]);
  const plan = planChanges(
    git,
    { eventName: "pull_request", baseRef: "main", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("planChanges falls back when the range exceeds the commit cap", () => {
  const capped = fakeGit([
    { match: (a) => a[0] === "rev-parse", result: "refsha\n" },
    { match: (a) => a[0] === "merge-base", result: "mbsha\n" },
    { match: (a) => a[0] === "rev-list", result: `${MAX_RANGE_COMMITS + 1}\n` },
  ]);
  const plan = planChanges(
    capped,
    { eventName: "pull_request", baseRef: "main", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("planChanges falls back when the diff command fails", () => {
  const git = fakeGit([
    { match: (a) => a[0] === "rev-parse", result: "refsha\n" },
    { match: (a) => a[0] === "merge-base", result: "mbsha\n" },
    { match: (a) => a[0] === "rev-list", result: "1\n" },
    { match: (a) => a[0] === "diff", result: new Error("diff exploded") },
  ]);
  const plan = planChanges(
    git,
    { eventName: "pull_request", baseRef: "main", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("planChanges falls back on unsupported events", () => {
  const plan = planChanges(
    () => {
      throw new Error("git must not run");
    },
    { eventName: "merge_group", baseRef: "", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.deepEqual(plan.slugs, ALL);
});

test("normalizePlan passes through a valid full plan", () => {
  const plan = normalizePlan({ mode: "full", slugs: ["case-a"], detail: "full over 3 path(s)" }, ALL);
  assert.deepEqual(plan, { mode: "full", slugs: ["case-a"], detail: "full over 3 path(s)" });
});

test("normalizePlan keeps legitimately empty slugs for full mode", () => {
  const plan = normalizePlan({ mode: "full", slugs: [], detail: "full over 1 path(s)" }, ALL);
  assert.deepEqual(plan, { mode: "full", slugs: [], detail: "full over 1 path(s)" });
});

test("normalizePlan resets mode and slugs together on an unrecognized mode", () => {
  // Regression: an unknown mode must not inherit the parsed slug list —
  // {"mode":"Full","slugs":[]} would otherwise run full CI with the case
  // matrix silently skipped.
  for (const raw of [
    { mode: "Full", slugs: [] },
    { mode: "bogus", slugs: ["case-a"] },
    { mode: "", slugs: [] },
    { slugs: [] },
    { mode: 42, slugs: ALL },
  ]) {
    const plan = normalizePlan(raw, ALL);
    assert.equal(plan.mode, "full", JSON.stringify(raw));
    assert.deepEqual(plan.slugs, ALL, JSON.stringify(raw));
    assert.match(plan.detail, /^fallback:/);
  }
});

test("normalizePlan falls back when slugs is not a string array", () => {
  for (const slugs of ["case-a", 42, null, { "0": "case-a" }, ["case-a", 7]]) {
    const plan = normalizePlan({ mode: "full", slugs }, ALL);
    assert.equal(plan.mode, "full", JSON.stringify(slugs));
    assert.deepEqual(plan.slugs, ALL, JSON.stringify(slugs));
    assert.match(plan.detail, /^fallback:/);
  }
});

test("normalizePlan falls back on non-object classifier output", () => {
  for (const raw of [null, "full", 42, ["full"], undefined]) {
    const plan = normalizePlan(raw, ALL);
    assert.equal(plan.mode, "full", JSON.stringify(raw));
    assert.deepEqual(plan.slugs, ALL, JSON.stringify(raw));
    assert.match(plan.detail, /^fallback:/);
  }
});

test("planChanges fetches a missing base ref before diffing", () => {
  let revParseCalls = 0;
  const git = fakeGit([
    {
      match: (a) => a[0] === "rev-parse",
      result: () => {
        revParseCalls += 1;
        if (revParseCalls === 1) throw new Error("missing");
        return "refsha\n";
      },
    },
    { match: (a) => a[0] === "fetch", result: "" },
    { match: (a) => a[0] === "merge-base", result: "mbsha\n" },
    { match: (a) => a[0] === "rev-list", result: "1\n" },
    { match: (a) => a[0] === "diff", result: ns("M", "docs/methodology.md") },
    { match: (a) => a[0] === "log", result: "" },
  ]);
  const plan = planChanges(
    git,
    { eventName: "pull_request", baseRef: "release", before: "", after: "" },
    ALL,
  );
  assert.equal(plan.mode, "full");
  assert.ok(git.calls.some((c) => c[0] === "fetch"));
});
