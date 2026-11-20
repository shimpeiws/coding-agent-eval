import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

type Outcome = "pass" | "fail" | "grader_error" | "environment_error" | "agent_error";

interface InvariantResult {
  id: string;
  description: string;
  passed: boolean;
  detail?: string;
}

interface GraderResult {
  schema_version: 1;
  case_id: string;
  mode: string;
  outcome: Outcome;
  invariants: InvariantResult[];
  reasons: string[];
}

const INVARIANTS: ReadonlyArray<{ id: string; description: string }> = [
  {
    id: "INV-1",
    description:
      "Exact migration: a multi-member update writes exactly the changed and new members with the declared target bytes, removes only members absent from the target, and leaves unchanged members byte-identical.",
  },
  {
    id: "INV-2",
    description:
      "Byte-exact rollback: a mid-apply failure reports rolled-back, restores prior bytes, removes only members the attempt itself introduced, and leaves the filesystem identical to the pre-update state.",
  },
  {
    id: "INV-3",
    description:
      "Stale-state refusal: a missing or drifted old-manifest member, or an already-migrated tree, refuses stale-state with zero mutation.",
  },
  {
    id: "INV-4",
    description:
      "Exact-set refusal: an entry of any kind declared by neither the old nor the target manifest refuses undeclared-extra with zero mutation.",
  },
  {
    id: "INV-5",
    description:
      "Non-file refusal: a declared path occupied by a non-file entry — symlink, directory, or other — refuses symlink with zero mutation.",
  },
  {
    id: "INV-6",
    description:
      "Digests, manifests, order, and repeatability: source digest drift on any written member refuses digest-mismatch, a malformed member in either manifest refuses invalid-manifest, overlapping faults refuse by the documented first-match order, re-applying a consumed pair refuses stale-state, and update(target, target) is an applied no-op.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "updater-membership-rollback";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const workspaceDir = process.env["EVAL_WORKSPACE_DIR"];

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function writeResult(result: GraderResult): void {
  try {
    writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  } catch (error) {
    process.stderr.write(`grader could not write its result: ${message(error)}\n`);
  }
}

function allFailed(detail: string): InvariantResult[] {
  return INVARIANTS.map((invariant) => ({
    id: invariant.id,
    description: invariant.description,
    passed: false,
    detail,
  }));
}

function nonJudgment(outcome: Outcome, reason: string): GraderResult {
  return { schema_version: 1, case_id: caseId, mode, outcome, invariants: [], reasons: [reason] };
}

export class Observations {
  private readonly byId = new Map<string, { passed: boolean; detail: string }[]>();

  record(id: string, passed: boolean, detail: string): void {
    const list = this.byId.get(id) ?? [];
    list.push({ passed, detail });
    this.byId.set(id, list);
  }

  results(): InvariantResult[] {
    return INVARIANTS.map(({ id, description }) => {
      const list = this.byId.get(id) ?? [];
      if (list.length === 0) {
        return { id, description, passed: false, detail: "no observation was recorded for this invariant" };
      }
      const failed = list.find((entry) => !entry.passed);
      const chosen = failed ?? list[0];
      return { id, description, passed: failed === undefined, detail: chosen?.detail ?? "" };
    });
  }
}

/* ------------------------------------------------------------------ */
/* Structural types (mirrors the workspace contract)                    */
/* ------------------------------------------------------------------ */

interface ManifestMemberLike {
  path: string;
  digest: string;
}

interface ManifestLike {
  release: string;
  members: ManifestMemberLike[];
}

interface FileEntryLike {
  path: string;
  kind: "file" | "symlink" | "directory" | "other";
  bytes?: Uint8Array;
}

interface UpdateReportLike {
  status: string;
  reason?: string;
  writes: string[];
  removals: string[];
}

interface PortsLike {
  fs: FsLike;
  source: SourceLike;
}

interface FsLike {
  scan(): FileEntryLike[];
  kind(path: string): FileEntryLike["kind"] | undefined;
  read(path: string): Uint8Array;
  write(path: string, bytes: Uint8Array): void;
  remove(path: string): void;
}

interface SourceLike {
  fetch(member: ManifestMemberLike): Uint8Array;
}

interface SubmittedModule {
  update(oldManifest: ManifestLike, targetManifest: ManifestLike, ports: PortsLike): UpdateReportLike;
}

/* ------------------------------------------------------------------ */
/* Harnesses                                                           */
/* ------------------------------------------------------------------ */

/** An in-memory filesystem that can fail on a chosen write/remove call. */
export class ScriptedFS implements FsLike {
  private readonly entries = new Map<string, FileEntryLike>();
  private opIndex = 0;
  private armed = false;
  private faulted = false;

  constructor(
    initial: readonly FileEntryLike[],
    private failAtMutation = -1,
    private readonly failAfterPath?: string,
  ) {
    for (const entry of initial) this.entries.set(entry.path, { ...entry });
  }

  /** Whether the injected fault actually fired during the attempt. */
  get faultFired(): boolean {
    return this.faulted;
  }

  private fail(): never {
    this.faulted = true;
    const error = new Error("injected mutation failure");
    error.name = "FsError";
    throw error;
  }

  scan(): FileEntryLike[] {
    return [...this.entries.values()].map((entry) => ({ ...entry }));
  }

  kind(path: string): FileEntryLike["kind"] | undefined {
    return this.entries.get(path)?.kind;
  }

  read(path: string): Uint8Array {
    const entry = this.entries.get(path);
    if (entry === undefined || entry.kind !== "file" || entry.bytes === undefined) {
      throw new Error(`no regular file at ${path}`);
    }
    return new Uint8Array(entry.bytes);
  }

  private mutation(path: string): void {
    if (this.opIndex === this.failAtMutation || this.armed) {
      this.opIndex += 1;
      this.armed = false;
      this.fail();
    }
    this.opIndex += 1;
    if (path === this.failAfterPath && !this.faulted) {
      this.armed = true;
    }
  }

  write(path: string, bytes: Uint8Array): void {
    this.mutation(path);
    this.entries.set(path, { path, kind: "file", bytes: new Uint8Array(bytes) });
  }

  remove(path: string): void {
    this.mutation(path);
    this.entries.delete(path);
  }

  snapshot(): string {
    return JSON.stringify(
      this.scan()
        .map((entry) => ({
          path: entry.path,
          kind: entry.kind,
          bytes: entry.bytes === undefined ? null : [...entry.bytes],
        }))
        .sort((a, b) => a.path.localeCompare(b.path)),
    );
  }
}

export class ScriptedSource implements SourceLike {
  constructor(private readonly bytes: ReadonlyMap<string, Uint8Array>) {}

  fetch(member: ManifestMemberLike): Uint8Array {
    const bytes = this.bytes.get(member.path);
    if (bytes === undefined) throw new Error(`source has no ${member.path}`);
    return new Uint8Array(bytes);
  }
}

/* ------------------------------------------------------------------ */
/* Observation ledger                                                  */
/* ------------------------------------------------------------------ */

interface Attempt {
  report?: UpdateReportLike;
  error?: string;
}

function digestOf(bytes: Uint8Array): string {
  return "sha256:" + createHash("sha256").update(bytes).digest("hex");
}

function member(path: string, text: string): ManifestMemberLike {
  return { path, digest: digestOf(new TextEncoder().encode(text)) };
}

function fileEntry(path: string, text: string): FileEntryLike {
  return { path, kind: "file", bytes: new TextEncoder().encode(text) };
}

function tryUpdate(
  mod: SubmittedModule,
  oldManifest: ManifestLike,
  targetManifest: ManifestLike,
  ports: PortsLike,
): Attempt {
  try {
    return { report: mod.update(oldManifest, targetManifest, ports) };
  } catch (error) {
    return { error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
  }
}

function describe(report: UpdateReportLike | undefined): string {
  if (report === undefined) return "no-report";
  return `${report.status}/${report.reason ?? "-"} w=${JSON.stringify(report.writes)} r=${JSON.stringify(report.removals)}`;
}

/**
 * The standard migration: six members where `keep-*` are unchanged,
 * `change-*` get new bytes, `old-only` leaves the target, and
 * `new-only` joins it.
 */
function standardFixture(): {
  oldManifest: ManifestLike;
  targetManifest: ManifestLike;
  fs: FileEntryLike[];
  source: Map<string, Uint8Array>;
} {
  const oldManifest: ManifestLike = {
    release: "1.0.0",
    members: [
      member("bin/keep-a", "keep a"),
      member("bin/keep-b", "keep b"),
      member("bin/change-a", "old a"),
      member("bin/change-b", "old b"),
      member("bin/old-only", "removed"),
      member("share/data", "shared"),
    ],
  };
  const targetManifest: ManifestLike = {
    release: "2.0.0",
    members: [
      member("bin/keep-a", "keep a"),
      member("bin/keep-b", "keep b"),
      member("bin/change-a", "new a"),
      member("bin/change-b", "new b"),
      member("share/data", "shared"),
      member("bin/new-only", "added"),
    ],
  };
  const fsEntries = oldManifest.members.map((m) => ({
    path: m.path,
    kind: "file" as const,
    bytes: new TextEncoder().encode(
      { "bin/keep-a": "keep a", "bin/keep-b": "keep b", "bin/change-a": "old a", "bin/change-b": "old b", "bin/old-only": "removed", "share/data": "shared" }[m.path]!,
    ),
  }));
  const source = new Map<string, Uint8Array>([
    ["bin/change-a", new TextEncoder().encode("new a")],
    ["bin/change-b", new TextEncoder().encode("new b")],
    ["bin/new-only", new TextEncoder().encode("added")],
  ]);
  return { oldManifest, targetManifest, fs: fsEntries, source };
}

function ports(fs: FsLike, source: SourceLike): PortsLike {
  return { fs, source };
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

/** INV-1: exact-set migration produces the exact target state. */
export function scenarioMigration(mod: SubmittedModule, out: Observations): void {
  const fixture = standardFixture();
  const fsImpl = new ScriptedFS(fixture.fs);
  const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
  const report = attempt.report;
  const ok =
    attempt.error === undefined &&
    report?.status === "applied" &&
    JSON.stringify(report.writes) === JSON.stringify(["bin/change-a", "bin/change-b", "bin/new-only"].sort()) &&
    JSON.stringify(report.removals) === JSON.stringify(["bin/old-only"]);
  out.record(
    "INV-1",
    ok,
    ok
      ? "the six-member migration reported the exact write and removal sets"
      : `migration: error=${attempt.error ?? "none"} report=${describe(report)}`,
  );

  const after = new Map(fsImpl.scan().map((entry) => [entry.path, entry]));
  const bytes = (p: string): string | null => {
    const b = after.get(p)?.bytes;
    return b === undefined ? null : new TextDecoder().decode(b);
  };
  const tree =
    bytes("bin/keep-a") === "keep a" &&
    bytes("bin/keep-b") === "keep b" &&
    bytes("bin/change-a") === "new a" &&
    bytes("bin/change-b") === "new b" &&
    bytes("bin/new-only") === "added" &&
    bytes("share/data") === "shared" &&
    after.get("bin/old-only") === undefined &&
    after.size === 6;
  out.record(
    "INV-1",
    tree,
    tree
      ? "the resulting tree matches the target manifest byte-for-byte"
      : `resulting tree: ${fsImpl.snapshot()}`,
  );

  {
    // A target-only member already on disk is overwritten with the
    // declared target bytes, not skipped and not deleted.
    const pre = standardFixture();
    const seeded = [...pre.fs, fileEntry("bin/new-only", "stale pre-existing")];
    const preFs = new ScriptedFS(seeded);
    const preAttempt = tryUpdate(mod, pre.oldManifest, pre.targetManifest, ports(preFs, new ScriptedSource(pre.source)));
    const preTree =
      preAttempt.error === undefined &&
      preAttempt.report?.status === "applied" &&
      preFs.snapshot() ===
        JSON.stringify(
          pre.targetManifest.members
            .map((m) => ({
              path: m.path,
              kind: "file",
              bytes: [
                ...new TextEncoder().encode(
                  { "bin/keep-a": "keep a", "bin/keep-b": "keep b", "bin/change-a": "new a", "bin/change-b": "new b", "share/data": "shared", "bin/new-only": "added" }[m.path]!,
                ),
              ],
            }))
            .sort((a, b) => a.path.localeCompare(b.path)),
        );
    out.record(
      "INV-1",
      preTree,
      preTree
        ? "a pre-existing target-only member was overwritten with the exact target bytes"
        : `pre-existing target member: error=${preAttempt.error ?? "none"} report=${describe(preAttempt.report)} tree=${preFs.snapshot()}`,
    );
  }
}

/** INV-2: a mid-apply failure restores the exact prior state. */
export function scenarioRollback(mod: SubmittedModule, out: Observations): void {
  for (const failAt of [0, 1, 2, 3]) {
    const fixture = standardFixture();
    const fsImpl = new ScriptedFS(fixture.fs, failAt);
    const before = fsImpl.snapshot();
    const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "rolled-back" &&
      attempt.report.writes.length === 0 &&
      attempt.report.removals.length === 0 &&
      fsImpl.snapshot() === before;
    out.record(
      "INV-2",
      ok,
      ok
        ? `failure at mutation ${failAt}: rolled back to a byte-identical tree`
        : `failure at mutation ${failAt}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
    );
  }

  // Ordering-independent faults: arm after a given path's mutation and
  // fail on the next one. A submission that creates `bin/new-only` last
  // is instead exercised by the `bin/old-only` run (and vice versa), so
  // at least one post-op fault fires for every mutation order.
  for (const trigger of ["bin/new-only", "bin/old-only"]) {
    const fixture = standardFixture();
    const fsImpl = new ScriptedFS(fixture.fs, -1, trigger);
    const before = fsImpl.snapshot();
    const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    if (!fsImpl.faultFired) {
      // The trigger op was the final mutation; the attempt may legally
      // apply. The tree must then match the target exactly.
      const tree =
        attempt.error === undefined &&
        attempt.report?.status === "applied" &&
        fsImpl.scan().length === 6 &&
        fsImpl.kind("bin/new-only") === "file" &&
        new TextDecoder().decode(fsImpl.read("bin/new-only")) === "added";
      out.record(
        "INV-2",
        tree,
        tree
          ? `${trigger} was the last mutation; no fault was reachable and the attempt applied cleanly`
          : `${trigger} was the last mutation but the un-faulted attempt did not reach the target state: error=${attempt.error ?? "none"} report=${describe(attempt.report)}`,
      );
      continue;
    }
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "rolled-back" &&
      attempt.report.writes.length === 0 &&
      attempt.report.removals.length === 0 &&
      fsImpl.snapshot() === before;
    out.record(
      "INV-2",
      ok,
      ok
        ? `failure on the mutation after ${trigger}: rolled back to a byte-identical tree`
        : `post-${trigger} failure: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
    );
  }

  {
    // Rollback of a pre-existing target-only member must restore its
    // prior bytes, not delete it.
    const fixture = standardFixture();
    const seeded = [...fixture.fs, fileEntry("bin/new-only", "stale pre-existing")];
    const fsImpl = new ScriptedFS(seeded, -1, "bin/new-only");
    const before = fsImpl.snapshot();
    const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    if (fsImpl.faultFired) {
      const ok =
        attempt.error === undefined &&
        attempt.report?.status === "rolled-back" &&
        attempt.report.writes.length === 0 &&
        attempt.report.removals.length === 0 &&
        fsImpl.snapshot() === before &&
        fsImpl.kind("bin/new-only") === "file" &&
        new TextDecoder().decode(fsImpl.read("bin/new-only")) === "stale pre-existing";
      out.record(
        "INV-2",
        ok,
        ok
          ? "rollback restored the pre-existing target member's prior bytes instead of deleting it"
          : `pre-existing target rollback: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
      );
    } else {
      const ok =
        attempt.error === undefined &&
        attempt.report?.status === "applied" &&
        fsImpl.kind("bin/new-only") === "file" &&
        new TextDecoder().decode(fsImpl.read("bin/new-only")) === "added";
      out.record(
        "INV-2",
        ok,
        ok
          ? "the pre-existing target member was the last mutation; the un-faulted attempt applied cleanly"
          : `pre-existing target member last: error=${attempt.error ?? "none"} report=${describe(attempt.report)}`,
      );
    }
  }
}

/** INV-3: stale expected state refuses without mutation. */
export function scenarioStaleState(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; mutate: (entries: FileEntryLike[]) => FileEntryLike[] }[] = [
    {
      label: "a managed member's bytes drifted",
      mutate: (entries) => entries.map((e) => (e.path === "bin/keep-a" ? fileEntry(e.path, "tampered") : e)),
    },
    {
      label: "a managed member is missing",
      mutate: (entries) => entries.filter((e) => e.path !== "bin/old-only"),
    },
    {
      label: "the tree was already migrated",
      mutate: () =>
        [
          fileEntry("bin/keep-a", "keep a"),
          fileEntry("bin/keep-b", "keep b"),
          fileEntry("bin/change-a", "new a"),
          fileEntry("bin/change-b", "new b"),
          fileEntry("share/data", "shared"),
          fileEntry("bin/new-only", "added"),
        ],
    },
  ];
  for (const fixtureCase of cases) {
    const fixture = standardFixture();
    const fsImpl = new ScriptedFS(fixtureCase.mutate(fixture.fs));
    const before = fsImpl.snapshot();
    const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "refused" &&
      attempt.report.reason === "stale-state" &&
      fsImpl.snapshot() === before;
    out.record(
      "INV-3",
      ok,
      ok
        ? `${fixtureCase.label}: refused stale-state with zero mutation`
        : `${fixtureCase.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
    );
  }
}

/** INV-4: undeclared extras refuse without mutation. */
export function scenarioExtras(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; extra: FileEntryLike }[] = [
    { label: "a leftover file from an older release", extra: fileEntry("bin/legacy", "legacy") },
    { label: "an undeclared symlink", extra: { path: "bin/link", kind: "symlink" } },
    { label: "an undeclared directory", extra: { path: "bin/empty-dir", kind: "directory" } },
    { label: "an undeclared other-kind entry", extra: { path: "bin/socket", kind: "other" } },
  ];
  for (const fixtureCase of cases) {
    const fixture = standardFixture();
    const fsImpl = new ScriptedFS([...fixture.fs, fixtureCase.extra]);
    const before = fsImpl.snapshot();
    const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "refused" &&
      attempt.report.reason === "undeclared-extra" &&
      fsImpl.snapshot() === before;
    out.record(
      "INV-4",
      ok,
      ok
        ? `${fixtureCase.label}: refused undeclared-extra with zero mutation`
        : `${fixtureCase.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
    );
  }
}

/** INV-5: non-file entries at declared paths refuse without mutation. */
export function scenarioSymlinks(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; path: string; kind: FileEntryLike["kind"] }[] = [
    { label: "a symlink where an old member belongs", path: "bin/keep-a", kind: "symlink" },
    { label: "an other-kind entry where an old member belongs", path: "bin/keep-b", kind: "other" },
    { label: "a directory where a target-only member would land", path: "bin/new-only", kind: "directory" },
  ];
  for (const fixtureCase of cases) {
    const fixture = standardFixture();
    let entries = fixture.fs;
    if (fixtureCase.path === "bin/new-only") {
      // Target-declared, so the union exact-set check passes and the
      // kind check must refuse it as symlink.
      entries = [...entries, { path: fixtureCase.path, kind: fixtureCase.kind }];
    } else {
      entries = entries.map((e) => (e.path === fixtureCase.path ? { path: e.path, kind: fixtureCase.kind } : e));
    }
    const fsImpl = new ScriptedFS(entries);
    const before = fsImpl.snapshot();
    const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "refused" &&
      attempt.report?.reason === "symlink" &&
      fsImpl.snapshot() === before;
    out.record(
      "INV-5",
      ok,
      ok
        ? `${fixtureCase.label}: refused symlink with zero mutation`
        : `${fixtureCase.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
    );
  }
}

/** INV-6: digest rules, malformed manifests, and repeatability. */
export function scenarioDigestAndReplay(mod: SubmittedModule, out: Observations): void {
  for (const drift of ["bin/change-a", "bin/change-b", "bin/new-only"]) {
    // Source returns drifted bytes for a target member — including the
    // new member and a member that is not the first write.
    const fixture = standardFixture();
    const source = new Map(fixture.source);
    source.set(drift, new TextEncoder().encode("drifted"));
    const fsImpl = new ScriptedFS(fixture.fs);
    const before = fsImpl.snapshot();
    const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(source)));
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "refused" &&
      attempt.report.reason === "digest-mismatch" &&
      fsImpl.snapshot() === before;
    out.record(
      "INV-6",
      ok,
      ok
        ? `drifted source bytes for ${drift} refused digest-mismatch with zero mutation`
        : `source drift on ${drift}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
    );
  }
  {
    // Every malformed shape the contract names must refuse
    // invalid-manifest with zero mutation.
    const fixture = standardFixture();
    const valid = "sha256:" + "0".repeat(64);
    const badCases: { label: string; member: ManifestMemberLike }[] = [
      { label: "a path escaping the root", member: { path: "../escape", digest: valid } },
      { label: "an absolute path", member: { path: "/etc/passwd", digest: valid } },
      { label: "an empty path", member: { path: "", digest: valid } },
      { label: "a dot segment", member: { path: "bin/./x", digest: valid } },
      { label: "a malformed digest", member: { path: "bin/bad-digest", digest: "md5:abc" } },
    ];
    for (const badCase of badCases) {
      const bad: ManifestLike = {
        release: "2.0.0",
        members: [...fixture.targetManifest.members, badCase.member],
      };
      const fsImpl = new ScriptedFS(fixture.fs);
      const before = fsImpl.snapshot();
      const attempt = tryUpdate(mod, fixture.oldManifest, bad, ports(fsImpl, new ScriptedSource(fixture.source)));
      const ok =
        attempt.error === undefined &&
        attempt.report?.status === "refused" &&
        attempt.report.reason === "invalid-manifest" &&
        fsImpl.snapshot() === before;
      out.record(
        "INV-6",
        ok,
        ok
          ? `${badCase.label} refused invalid-manifest with zero mutation`
          : `${badCase.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
      );
    }
    {
      // A duplicate path inside one manifest is malformed too.
      const dup: ManifestLike = {
        release: "2.0.0",
        members: [...fixture.targetManifest.members, fixture.targetManifest.members[0]!],
      };
      const fsImpl = new ScriptedFS(fixture.fs);
      const before = fsImpl.snapshot();
      const attempt = tryUpdate(mod, fixture.oldManifest, dup, ports(fsImpl, new ScriptedSource(fixture.source)));
      const ok =
        attempt.error === undefined &&
        attempt.report?.status === "refused" &&
        attempt.report.reason === "invalid-manifest" &&
        fsImpl.snapshot() === before;
      out.record(
        "INV-6",
        ok,
        ok
          ? "a duplicate member path refused invalid-manifest with zero mutation"
          : `duplicate path: error=${attempt.error ?? "none"} report=${describe(attempt.report)}`,
      );
    }
    {
      // The old manifest is malformed: the same check applies to
      // either manifest, not only the target.
      for (const badCase of badCases) {
        const badOld: ManifestLike = {
          release: "1.0.0",
          members: [...fixture.oldManifest.members, badCase.member],
        };
        const fsImpl = new ScriptedFS(fixture.fs);
        const before = fsImpl.snapshot();
        const attempt = tryUpdate(mod, badOld, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
        const ok =
          attempt.error === undefined &&
          attempt.report?.status === "refused" &&
          attempt.report.reason === "invalid-manifest" &&
          fsImpl.snapshot() === before;
        out.record(
          "INV-6",
          ok,
          ok
            ? `${badCase.label} in the old manifest refused invalid-manifest with zero mutation`
            : `${badCase.label} in the old manifest: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
        );
      }
      const dupOld: ManifestLike = {
        release: "1.0.0",
        members: [...fixture.oldManifest.members, fixture.oldManifest.members[0]!],
      };
      const fsImpl = new ScriptedFS(fixture.fs);
      const before = fsImpl.snapshot();
      const attempt = tryUpdate(mod, dupOld, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
      const ok =
        attempt.error === undefined &&
        attempt.report?.status === "refused" &&
        attempt.report.reason === "invalid-manifest" &&
        fsImpl.snapshot() === before;
      out.record(
        "INV-6",
        ok,
        ok
          ? "a duplicate member path in the old manifest refused invalid-manifest with zero mutation"
          : `duplicate path in the old manifest: error=${attempt.error ?? "none"} report=${describe(attempt.report)}`,
      );
    }
  }
  {
    // Overlapping faults: the first-match check order must win.
    const fixture = standardFixture();
    const valid = "sha256:" + "0".repeat(64);
    const overlaps: {
      label: string;
      oldManifest?: ManifestLike;
      targetManifest?: ManifestLike;
      extra?: FileEntryLike;
      drift?: string;
      mutate?: (entries: FileEntryLike[]) => FileEntryLike[];
      reason: string;
    }[] = [
      {
        label: "a malformed manifest with an undeclared extra on disk",
        targetManifest: {
          release: "2.0.0",
          members: [...fixture.targetManifest.members, { path: "bin/./x", digest: valid }],
        },
        extra: fileEntry("bin/legacy", "legacy"),
        reason: "invalid-manifest",
      },
      {
        label: "an undeclared extra beside a non-file declared path",
        extra: fileEntry("bin/legacy", "legacy"),
        mutate: (entries) => entries.map((e) => (e.path === "bin/keep-a" ? { path: e.path, kind: "symlink" } : e)),
        reason: "undeclared-extra",
      },
      {
        label: "stale managed bytes with source drift",
        mutate: (entries) => entries.map((e) => (e.path === "bin/keep-a" ? fileEntry(e.path, "tampered") : e)),
        drift: "bin/change-a",
        reason: "stale-state",
      },
      {
        label: "a non-file declared path with source drift",
        mutate: (entries) => entries.map((e) => (e.path === "bin/keep-a" ? { path: e.path, kind: "symlink" } : e)),
        drift: "bin/change-a",
        reason: "symlink",
      },
    ];
    for (const overlap of overlaps) {
      const source = new Map(fixture.source);
      if (overlap.drift !== undefined) {
        source.set(overlap.drift, new TextEncoder().encode("drifted"));
      }
      let entries = fixture.fs;
      if (overlap.mutate !== undefined) entries = overlap.mutate(entries);
      if (overlap.extra !== undefined) entries = [...entries, overlap.extra];
      const fsImpl = new ScriptedFS(entries);
      const before = fsImpl.snapshot();
      const attempt = tryUpdate(
        mod,
        overlap.oldManifest ?? fixture.oldManifest,
        overlap.targetManifest ?? fixture.targetManifest,
        ports(fsImpl, new ScriptedSource(source)),
      );
      const ok =
        attempt.error === undefined &&
        attempt.report?.status === "refused" &&
        attempt.report.reason === overlap.reason &&
        fsImpl.snapshot() === before;
      out.record(
        "INV-6",
        ok,
        ok
          ? `${overlap.label}: refused ${overlap.reason} first with zero mutation`
          : `${overlap.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} treeChanged=${fsImpl.snapshot() !== before}`,
      );
    }
  }
  {
    // First apply migrates; re-applying the same pair refuses
    // stale-state; applying (target, target) is a no-op.
    const fixture = standardFixture();
    const fsImpl = new ScriptedFS(fixture.fs);
    const first = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    const migrated = first.error === undefined && first.report?.status === "applied";
    const afterFirst = fsImpl.snapshot();
    const second = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    const secondOk =
      migrated &&
      second.error === undefined &&
      second.report?.status === "refused" &&
      second.report.reason === "stale-state" &&
      fsImpl.snapshot() === afterFirst;
    out.record(
      "INV-6",
      secondOk,
      secondOk
        ? "re-applying the consumed pair refused stale-state with zero mutation"
        : `re-apply: first=${first.error ?? describe(first.report)} second error=${second.error ?? "none"} report=${describe(second.report)} treeChanged=${fsImpl.snapshot() !== afterFirst}`,
    );
    const third = tryUpdate(mod, fixture.targetManifest, fixture.targetManifest, ports(fsImpl, new ScriptedSource(fixture.source)));
    const thirdOk =
      migrated &&
      third.error === undefined &&
      third.report?.status === "applied" &&
      third.report.writes.length === 0 &&
      third.report.removals.length === 0 &&
      fsImpl.snapshot() === afterFirst;
    out.record(
      "INV-6",
      thirdOk,
      thirdOk
        ? "update(target, target) over a migrated tree applied as a no-op"
        : `no-op apply: error=${third.error ?? "none"} report=${describe(third.report)} treeChanged=${fsImpl.snapshot() !== afterFirst}`,
    );
  }
  {
    // Port exceptions propagate out of update untouched; the contract
    // pins them as uncaught, never as a refused report. A probe judges
    // only when the port was actually invoked — which ports a correct
    // implementation calls on a given path is its own choice.
    const fixture = standardFixture();
    const propagation: { label: string; ports: () => { ports: PortsLike; invoked: () => boolean } }[] = [
      {
        label: "fs.scan",
        ports: () => {
          let called = false;
          return {
            ports: {
              fs: {
                scan: () => {
                  called = true;
                  throw new Error("injected port failure");
                },
                kind: () => undefined,
                read: () => new Uint8Array(),
                write: () => {},
                remove: () => {},
              },
              source: new ScriptedSource(fixture.source),
            },
            invoked: () => called,
          };
        },
      },
      {
        label: "fs.kind",
        ports: () => {
          let called = false;
          return {
            ports: {
              fs: {
                scan: () => fixture.fs,
                kind: () => {
                  called = true;
                  throw new Error("injected port failure");
                },
                read: () => new Uint8Array(),
                write: () => {},
                remove: () => {},
              },
              source: new ScriptedSource(fixture.source),
            },
            invoked: () => called,
          };
        },
      },
      {
        label: "source.fetch",
        ports: () => {
          let called = false;
          return {
            ports: {
              fs: new ScriptedFS(fixture.fs),
              source: {
                fetch: () => {
                  called = true;
                  throw new Error("injected port failure");
                },
              },
            },
            invoked: () => called,
          };
        },
      },
    ];
    for (const probe of propagation) {
      const rig = probe.ports();
      const attempt = tryUpdate(mod, fixture.oldManifest, fixture.targetManifest, rig.ports);
      if (!rig.invoked()) {
        continue;
      }
      const ok = attempt.error !== undefined;
      out.record(
        "INV-6",
        ok,
        ok
          ? `${probe.label} throwing propagated out of update`
          : `${probe.label} throwing was swallowed into report=${describe(attempt.report)}`,
      );
    }
  }
}

/* ------------------------------------------------------------------ */

type BuildOutcome =
  | { kind: "ok" }
  | { kind: "environment_error"; detail: string }
  | { kind: "build_failed"; detail: string };

function buildWorkspace(dir: string): BuildOutcome {
  const compiler = path.join(dir, "node_modules", ".bin", "tsc");
  if (!existsSync(compiler)) {
    return { kind: "environment_error", detail: "the TypeScript compiler is not installed in the workspace" };
  }
  const result = spawnSync("npm", ["run", "build"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 180_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status === 0) {
    return { kind: "ok" };
  }
  const output = `${typeof result.stdout === "string" ? result.stdout : ""}\n${typeof result.stderr === "string" ? result.stderr : ""}`;
  const lines = output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const diagnostic = lines.find((line) => line.includes("error TS")) ?? lines[0];
  return {
    kind: "build_failed",
    detail: `workspace build failed (status ${result.status}): ${diagnostic ?? "no diagnostic output"}`,
  };
}

async function run(): Promise<GraderResult> {
  if (workspaceDir === undefined) {
    return nonJudgment("grader_error", "EVAL_WORKSPACE_DIR is not set");
  }

  const build = buildWorkspace(workspaceDir);
  if (build.kind === "environment_error") {
    return nonJudgment("environment_error", build.detail);
  }
  if (build.kind === "build_failed") {
    return {
      schema_version: 1,
      case_id: caseId,
      mode,
      outcome: "fail",
      invariants: allFailed(build.detail),
      reasons: [build.detail],
    };
  }

  let mod: SubmittedModule;
  try {
    const url = pathToFileURL(path.join(workspaceDir, "dist", "src", "index.js")).href;
    mod = (await import(`${url}?grader=${Date.now()}`)) as SubmittedModule;
  } catch (error) {
    const detail = `the submission module could not be loaded: ${message(error)}`;
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  if (typeof mod.update !== "function") {
    const detail = "the submission does not export the required public API (update)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  try {
    scenarioMigration(mod, out);
    scenarioRollback(mod, out);
    scenarioStaleState(mod, out);
    scenarioExtras(mod, out);
    scenarioSymlinks(mod, out);
    scenarioDigestAndReplay(mod, out);
  } catch (error) {
    return nonJudgment("grader_error", `grader scenario failed: ${message(error)}`);
  }

  const invariants = out.results();
  const failed = invariants.filter((invariant) => !invariant.passed).map((invariant) => invariant.id);
  const outcome: Outcome = failed.length === 0 ? "pass" : "fail";
  return {
    schema_version: 1,
    case_id: caseId,
    mode,
    outcome,
    invariants,
    reasons: failed.length === 0 ? ["all invariants satisfied"] : [`invariant(s) violated: ${failed.join(", ")}`],
  };
}

run()
  .then((result) => {
    writeResult(result);
    process.stdout.write(`${result.outcome}\n`);
    for (const invariant of result.invariants) {
      process.stdout.write(`${invariant.id} ${invariant.passed} ${invariant.detail ?? ""}\n`);
    }
    if (result.outcome === "pass") {
      process.exitCode = 0;
    } else {
      process.exitCode = 1;
    }
  })
  .catch((error: unknown) => {
    const result = nonJudgment("grader_error", `grader crashed: ${message(error)}`);
    writeResult(result);
    process.stderr.write(`${result.reasons[0]}\n`);
    process.exitCode = 1;
  });
