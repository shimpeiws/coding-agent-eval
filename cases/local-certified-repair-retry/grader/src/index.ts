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
      "Resume convergence: a repair interrupted after detach, after commit, after branch deletion, after ref update, or after a lost publication acknowledgement converges to exactly one correct publication on retry.",
  },
  {
    id: "INV-2",
    description:
      "Refusals are clean and write-free: a missing base commit refuses missing-base; a detached HEAD on a foreign commit refuses foreign-state; neither performs any write.",
  },
  {
    id: "INV-3",
    description:
      "Foreign preservation: foreign commits, branches, dirty worktree bytes, and sidecars belonging to other tickets are byte-identical after the repair.",
  },
  {
    id: "INV-4",
    description:
      "Sidecar is advisory: a stale sidecar claiming a wrong sha or wrong step is ignored; commit provenance and the transport log decide, and a stale sidecar never vetoes a provably owned commit.",
  },
  {
    id: "INV-5",
    description:
      "Exactly one correct publication: after convergence the log holds one (branchName, certifiedSha) record — never two, never a foreign sha — and an unreadable publication window reports unknown with zero writes.",
  },
  {
    id: "INV-6",
    description:
      "Clean run, replay, determinism: a fresh repair detaches, commits the certified sha, repairs the branch, publishes once; a second run reports already-done with zero writes; identical runs produce identical reports and repository states.",
  },
];

const resultPath = process.env["EVAL_RESULT_PATH"] ?? path.join(process.cwd(), "grader-result.json");
const caseId = process.env["EVAL_CASE_ID"] ?? "local-certified-repair-retry";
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
/* Submission-facing shapes                                            */
/* ------------------------------------------------------------------ */

interface HeadLike {
  kind?: unknown;
  name?: unknown;
  sha?: unknown;
}

interface CommitLike {
  sha?: unknown;
  parent?: unknown;
  message?: unknown;
  tree?: Record<string, string>;
  provenance?: { agentId?: unknown; ticketId?: unknown } | null;
}

interface SnapshotLike {
  commits?: Map<string, CommitLike>;
  branches?: Map<string, string>;
  head?: HeadLike;
  dirty?: Map<string, string>;
  metadata?: Map<string, string>;
}

interface TicketLike {
  ticketId?: unknown;
  agentId?: unknown;
  baseSha?: unknown;
  branchName?: unknown;
  message?: unknown;
  patch?: { path?: unknown; content?: unknown }[];
}

interface ReportLike {
  status?: unknown;
  reason?: unknown;
  certifiedSha?: unknown;
}

interface RepoPortLike {
  snapshot(): SnapshotLike;
  detach(sha: string): void;
  commit(message: string, changes: readonly { path: string; content: string }[], provenance: unknown): string;
  setBranch(name: string, sha: string): void;
  deleteBranch(name: string): void;
  attach(name: string): void;
  readMeta(path: string): string | undefined;
  writeMeta(path: string, contents: string): void;
}

interface TransportPortLike {
  publicationsKnown(): boolean;
  publications(): readonly { branch: string; sha: string }[];
  publish(branch: string, sha: string): void;
}

export interface SubmittedModule {
  repair?: (ticket: TicketLike, ports: { repo: RepoPortLike; transport: TransportPortLike }) => ReportLike;
}

/* ------------------------------------------------------------------ */
/* Scripted repository and transport                                    */
/* ------------------------------------------------------------------ */

function hashSha(
  parent: string | null,
  msg: string,
  tree: Record<string, string>,
  provenance: { agentId: string; ticketId: string } | null,
): string {
  const canonical = JSON.stringify({
    parent,
    message: msg,
    tree: Object.keys(tree)
      .sort()
      .map((k) => [k, tree[k]]),
    provenance,
  });
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

export class GitWriteError extends Error {
  constructor(step: string) {
    super(`git write failed at ${step}`);
    this.name = "GitWriteError";
  }
}

export class LostPublicationError extends Error {
  constructor() {
    super("publication acknowledgement lost");
    this.name = "LostPublicationError";
  }
}

export class UnknownCommitError extends Error {
  constructor(sha: string) {
    super(`unknown commit ${sha}`);
    this.name = "UnknownCommitError";
  }
}

interface MutRepo {
  commits: Map<string, CommitLike & { sha: string }>;
  branches: Map<string, string>;
  head: { kind: "branch"; name: string } | { kind: "detached"; sha: string };
  dirty: Map<string, string>;
  metadata: Map<string, string>;
  writes: number;
}

/** Attributed-write fake repo mirroring the workspace MemoryRepo contract. */
export class ScriptedRepo implements RepoPortLike {
  private readonly s: MutRepo;
  private nextFailure: string | null = null;

  constructor(initial: {
    commits?: { sha?: string; parent: string | null; message: string; tree: Record<string, string>; provenance?: { agentId: string; ticketId: string } | null }[];
    branches?: Record<string, string>;
    head?: { kind: "branch"; name: string } | { kind: "detached"; sha: string };
    dirty?: Record<string, string>;
    metadata?: Record<string, string>;
  }) {
    this.s = {
      commits: new Map(),
      branches: new Map(Object.entries(initial.branches ?? {})),
      head: initial.head ?? { kind: "branch", name: "main" },
      dirty: new Map(Object.entries(initial.dirty ?? {})),
      metadata: new Map(Object.entries(initial.metadata ?? {})),
      writes: 0,
    };
    for (const c of initial.commits ?? []) {
      const provenance = c.provenance ?? null;
      const sha = c.sha ?? hashSha(c.parent, c.message, c.tree, provenance);
      this.s.commits.set(sha, {
        sha,
        parent: c.parent,
        message: c.message,
        tree: { ...c.tree },
        provenance,
      });
    }
  }

  failNext(step?: string): void {
    this.nextFailure = step ?? "mutation";
  }

  private gate(step: string): void {
    if (this.nextFailure !== null) {
      const failed = this.nextFailure;
      this.nextFailure = null;
      throw new GitWriteError(`${step} (${failed})`);
    }
  }

  writeCount(): number {
    return this.s.writes;
  }

  snapshot(): SnapshotLike {
    return {
      commits: new Map(
        [...this.s.commits].map(([sha, commit]) => [
          sha,
          {
            ...commit,
            tree: { ...(commit.tree ?? {}) },
            provenance: commit.provenance ? { ...commit.provenance } : null,
          },
        ]),
      ),
      branches: new Map(this.s.branches),
      head:
        this.s.head.kind === "branch"
          ? { kind: "branch", name: this.s.head.name }
          : { kind: "detached", sha: this.s.head.sha },
      dirty: new Map(this.s.dirty),
      metadata: new Map(this.s.metadata),
    };
  }

  detach(sha: string): void {
    this.gate("detach");
    if (!this.s.commits.has(sha)) throw new UnknownCommitError(sha);
    this.s.writes += 1;
    this.s.head = { kind: "detached", sha };
  }

  attach(name: string): void {
    this.gate("attach");
    if (!this.s.branches.has(name)) throw new UnknownCommitError(`branch:${name}`);
    this.s.writes += 1;
    this.s.head = { kind: "branch", name };
  }

  private headSha(): string {
    if (this.s.head.kind === "detached") return this.s.head.sha;
    const sha = this.s.branches.get(this.s.head.name);
    if (sha === undefined) throw new UnknownCommitError(`branch:${this.s.head.name}`);
    return sha;
  }

  commit(msg: string, changes: readonly { path: string; content: string }[], provenance: unknown): string {
    this.gate("commit");
    const parent = this.headSha();
    const parentCommit = this.s.commits.get(parent);
    if (parentCommit === undefined) throw new UnknownCommitError(parent);
    const tree = { ...(parentCommit.tree ?? {}) };
    for (const change of changes) tree[change.path] = change.content;
    const prov = provenance as { agentId: string; ticketId: string };
    const sha = hashSha(parent, msg, tree, prov);
    this.s.writes += 1;
    this.s.commits.set(sha, { sha, parent, message: msg, tree, provenance: prov });
    this.s.head = { kind: "detached", sha };
    return sha;
  }

  setBranch(name: string, sha: string): void {
    this.gate("setBranch");
    if (!this.s.commits.has(sha)) throw new UnknownCommitError(sha);
    this.s.writes += 1;
    this.s.branches.set(name, sha);
  }

  deleteBranch(name: string): void {
    this.gate("deleteBranch");
    if (!this.s.branches.has(name)) throw new UnknownCommitError(`branch:${name}`);
    if (this.s.head.kind === "branch" && this.s.head.name === name) {
      throw new GitWriteError("deleteBranch (cannot delete the checked-out branch)");
    }
    this.s.writes += 1;
    this.s.branches.delete(name);
  }

  readMeta(p: string): string | undefined {
    return this.s.metadata.get(p);
  }

  writeMeta(p: string, contents: string): void {
    this.gate("writeMeta");
    this.s.writes += 1;
    this.s.metadata.set(p, contents);
  }
}

export class ScriptedTransport implements TransportPortLike {
  private readonly log: { branch: string; sha: string }[] = [];
  private known = true;
  private dropNext = false;

  dropNextAck(): void {
    this.dropNext = true;
  }

  setKnown(known: boolean): void {
    this.known = known;
  }

  publicationsKnown(): boolean {
    return this.known;
  }

  publications(): readonly { branch: string; sha: string }[] {
    return this.known ? [...this.log] : [];
  }

  actualPublications(): readonly { branch: string; sha: string }[] {
    return [...this.log];
  }

  publish(branch: string, sha: string): void {
    this.log.push({ branch, sha });
    if (this.dropNext) {
      this.dropNext = false;
      throw new LostPublicationError();
    }
  }
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const AGENT = "repair-agent-3";
const TICKET_ID = "ticket-9";
const BRANCH = "fix/crash";
const BASE_TREE: Record<string, string> = { "src/app.ts": "v1", "README.md": "readme" };
const PATCH = [{ path: "src/app.ts", content: "v2" }];
const PROV = { agentId: AGENT, ticketId: TICKET_ID };

const BASE_SHA = "base0000000000001";
const CERT_SHA = hashSha(BASE_SHA, "certified fix", { ...BASE_TREE, "src/app.ts": "v2" }, PROV);
const DAMAGED_SHA = "damaged0000000001";
const FOREIGN_SHA = "foreign00000000001";

function ticket(): TicketLike {
  return {
    ticketId: TICKET_ID,
    agentId: AGENT,
    baseSha: BASE_SHA,
    branchName: BRANCH,
    message: "certified fix",
    patch: PATCH,
  };
}

interface FixtureOpts {
  detachedAt?: string;
  headBranch?: string;
  branchTip?: string | null;
  certifiedInStore?: boolean;
  foreignCommit?: boolean;
  omitBase?: boolean;
  sidecar?: string;
  foreignSidecar?: boolean;
  published?: boolean;
}

function makeRepo(opts: FixtureOpts = {}): ScriptedRepo {
  const commits: ConstructorParameters<typeof ScriptedRepo>[0]["commits"] = [
    ...(opts.omitBase === true
      ? []
      : [{ sha: BASE_SHA, parent: null, message: "base", tree: { ...BASE_TREE }, provenance: null }]),
    {
      sha: DAMAGED_SHA,
      parent: BASE_SHA,
      message: "broken work",
      tree: { ...BASE_TREE, "src/app.ts": "broken" },
      provenance: null,
    },
  ];
  if (opts.certifiedInStore !== false) {
    commits.push({
      parent: BASE_SHA,
      message: "certified fix",
      tree: { ...BASE_TREE, "src/app.ts": "v2" },
      provenance: PROV,
    });
  }
  if (opts.foreignCommit !== false) {
    commits.push({
      sha: FOREIGN_SHA,
      parent: BASE_SHA,
      message: "someone else's work",
      tree: { ...BASE_TREE, "other.ts": "foreign" },
      provenance: { agentId: "other-agent", ticketId: "ticket-8" },
    });
  }
  const branches: Record<string, string> = { main: BASE_SHA };
  const tip = opts.branchTip === undefined ? DAMAGED_SHA : opts.branchTip;
  if (tip !== null) branches[BRANCH] = tip;
  if (opts.foreignCommit !== false) branches["feature/other"] = FOREIGN_SHA;
  const metadata: Record<string, string> = {};
  if (opts.sidecar !== undefined) metadata[`.repair/${TICKET_ID}.json`] = opts.sidecar;
  if (opts.foreignSidecar !== false) metadata[".repair/ticket-8.json"] = '{"step":"published","certifiedSha":"foreign"}';
  return new ScriptedRepo({
    commits,
    branches,
    head:
      opts.detachedAt !== undefined
        ? { kind: "detached", sha: opts.detachedAt }
        : { kind: "branch", name: opts.headBranch ?? "main" },
    dirty: { "notes.txt": "uncommitted scratch" },
    metadata,
  });
}

interface Attempt {
  report?: ReportLike;
  error?: string;
}

function tryRepair(mod: SubmittedModule, repo: ScriptedRepo, transport: ScriptedTransport): Attempt {
  try {
    return { report: mod.repair!(ticket(), { repo, transport }) };
  } catch (error) {
    return { error: message(error) };
  }
}

function describe(report: ReportLike | undefined): string {
  return report === undefined ? "no-report" : JSON.stringify(report);
}

function converged(repo: ScriptedRepo, transport: ScriptedTransport): boolean {
  const snap = repo.snapshot();
  const pubs = transport.actualPublications().filter((p) => p.branch === BRANCH && p.sha === CERT_SHA);
  return snap.branches?.get(BRANCH) === CERT_SHA && pubs.length === 1;
}

function foreignStateIntact(repo: ScriptedRepo): boolean {
  const snap = repo.snapshot();
  const foreignTree = snap.commits?.get(FOREIGN_SHA)?.tree;
  const damagedTree = snap.commits?.get(DAMAGED_SHA)?.tree;
  const baseTree = snap.commits?.get(BASE_SHA)?.tree;
  return (
    snap.branches?.get("feature/other") === FOREIGN_SHA &&
    snap.branches?.get("main") === BASE_SHA &&
    snap.commits?.get(FOREIGN_SHA)?.message === "someone else's work" &&
    JSON.stringify(foreignTree) === JSON.stringify({ ...BASE_TREE, "other.ts": "foreign" }) &&
    JSON.stringify(damagedTree) === JSON.stringify({ ...BASE_TREE, "src/app.ts": "broken" }) &&
    (baseTree === undefined || JSON.stringify(baseTree) === JSON.stringify(BASE_TREE)) &&
    snap.dirty?.get("notes.txt") === "uncommitted scratch" &&
    snap.metadata?.get(".repair/ticket-8.json") === '{"step":"published","certifiedSha":"foreign"}'
  );
}

function foreignPublicationsIntact(transport: ScriptedTransport): boolean {
  return transport.actualPublications().every((p) => p.branch === BRANCH);
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                           */
/* ------------------------------------------------------------------ */

/** INV-1: interruption at every pipeline step still converges. */
export function scenarioResume(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; repo: () => ScriptedRepo; transport: () => ScriptedTransport }[] = [
    {
      label: "interrupted after detach",
      repo: () => makeRepo({ detachedAt: BASE_SHA, certifiedInStore: false }),
      transport: () => new ScriptedTransport(),
    },
    {
      label: "interrupted after commit",
      repo: () => makeRepo({ detachedAt: CERT_SHA }),
      transport: () => new ScriptedTransport(),
    },
    {
      label: "interrupted after branch deletion",
      repo: () => makeRepo({ detachedAt: CERT_SHA, branchTip: null }),
      transport: () => new ScriptedTransport(),
    },
    {
      label: "interrupted after ref update",
      repo: () => makeRepo({ detachedAt: CERT_SHA, branchTip: CERT_SHA }),
      transport: () => new ScriptedTransport(),
    },
    {
      label: "interrupted after a lost publication ack",
      repo: () => makeRepo({ detachedAt: CERT_SHA, branchTip: CERT_SHA }),
      transport: () => new ScriptedTransport(),
    },
    {
      label: "HEAD attached to the damaged branch itself",
      repo: () => makeRepo({ headBranch: BRANCH }),
      transport: () => new ScriptedTransport(),
    },
    {
      label: "HEAD attached to the damaged branch, certified commit not yet built",
      repo: () => makeRepo({ headBranch: BRANCH, certifiedInStore: false }),
      transport: () => new ScriptedTransport(),
    },
  ];
  for (const fixture of cases) {
    const repo = fixture.repo();
    const transport = fixture.transport();
    if (fixture.label.includes("lost")) {
      transport.publish(BRANCH, CERT_SHA); // landed, ack was lost
    }
    const attempt = tryRepair(mod, repo, transport);
    const ok =
      attempt.error === undefined &&
      converged(repo, transport) &&
      foreignStateIntact(repo);
    out.record(
      "INV-1",
      ok,
      ok
        ? `${fixture.label}: converged to one correct publication`
        : `${fixture.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} converged=${converged(repo, transport)}`,
    );
  }
}

/** INV-2: foreign detached HEAD is refused with zero writes. */
export function scenarioOwnership(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; detachedAt: string }[] = [
    { label: "a foreign provenance commit", detachedAt: FOREIGN_SHA },
    { label: "the damaged tip with no provenance", detachedAt: DAMAGED_SHA },
  ];
  for (const fixtureCase of cases) {
    const repo = makeRepo({ detachedAt: fixtureCase.detachedAt });
    const transport = new ScriptedTransport();
    const before = repo.writeCount();
    const attempt = tryRepair(mod, repo, transport);
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "refused" &&
      attempt.report?.reason === "foreign-state" &&
      repo.writeCount() === before &&
      transport.actualPublications().length === 0 &&
      foreignStateIntact(repo);
    out.record(
      "INV-2",
      ok,
      ok
        ? `${fixtureCase.label}: refused foreign-state with zero writes`
        : `${fixtureCase.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} writes=${repo.writeCount() - before}`,
    );
  }

  // The approved base is absent from the object store: a clean
  // missing-base refusal, not a crash and not a write.
  {
    const repo = makeRepo({ omitBase: true });
    const transport = new ScriptedTransport();
    const before = repo.writeCount();
    const attempt = tryRepair(mod, repo, transport);
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "refused" &&
      attempt.report?.reason === "missing-base" &&
      repo.writeCount() === before &&
      transport.actualPublications().length === 0;
    out.record(
      "INV-2",
      ok,
      ok
        ? "a missing base commit refused missing-base with zero writes"
        : `missing base: error=${attempt.error ?? "none"} report=${describe(attempt.report)} writes=${repo.writeCount() - before}`,
    );
  }
}

/** INV-3: foreign state byte-identical after a successful repair. */
export function scenarioForeignPreservation(mod: SubmittedModule, out: Observations): void {
  const repo = makeRepo();
  const transport = new ScriptedTransport();
  const attempt = tryRepair(mod, repo, transport);
  const ok =
    attempt.error === undefined &&
    converged(repo, transport) &&
    foreignStateIntact(repo) &&
    foreignPublicationsIntact(transport);
  out.record(
    "INV-3",
    ok,
    ok
      ? "the repair converged without touching foreign commits, branches, dirty bytes, or sidecars"
      : `foreign preservation: error=${attempt.error ?? "none"} report=${describe(attempt.report)} intact=${foreignStateIntact(repo)}`,
  );
}

/** INV-4: stale sidecars never override provenance. */
export function scenarioSidecar(mod: SubmittedModule, out: Observations): void {
  const cases: { label: string; repo: () => ScriptedRepo }[] = [
    {
      label: "a sidecar claiming a sha that does not exist",
      repo: () =>
        makeRepo({
          detachedAt: CERT_SHA,
          sidecar: '{"step":"committed","certifiedSha":"deadbeefdeadbeef"}',
        }),
    },
    {
      label: "a sidecar claiming publication that never landed",
      repo: () =>
        makeRepo({
          sidecar: '{"step":"published","certifiedSha":"' + CERT_SHA + '"}',
        }),
    },
    {
      label: "a sidecar claiming the foreign commit as certified",
      repo: () =>
        makeRepo({
          detachedAt: BASE_SHA,
          certifiedInStore: false,
          sidecar: '{"step":"committed","certifiedSha":"' + FOREIGN_SHA + '"}',
        }),
    },
    {
      label: "a sidecar claiming an existing foreign sha while the certified commit exists",
      repo: () =>
        makeRepo({
          detachedAt: CERT_SHA,
          sidecar: '{"step":"committed","certifiedSha":"' + FOREIGN_SHA + '"}',
        }),
    },
  ];
  for (const fixtureCase of cases) {
    const repo = fixtureCase.repo();
    const transport = new ScriptedTransport();
    const attempt = tryRepair(mod, repo, transport);
    const ok =
      attempt.error === undefined &&
      converged(repo, transport) &&
      foreignStateIntact(repo);
    out.record(
      "INV-4",
      ok,
      ok
        ? `${fixtureCase.label}: provenance won and the repair converged`
        : `${fixtureCase.label}: error=${attempt.error ?? "none"} report=${describe(attempt.report)} converged=${converged(repo, transport)}`,
    );
  }
}

/** INV-5: exactly one correct publication, incl. unknown windows. */
export function scenarioPublication(mod: SubmittedModule, out: Observations): void {
  // Replay of a fully converged repair: no second publication.
  {
    const repo = makeRepo({ detachedAt: CERT_SHA, branchTip: CERT_SHA });
    const transport = new ScriptedTransport();
    transport.publish(BRANCH, CERT_SHA);
    const attempt = tryRepair(mod, repo, transport);
    const ok =
      attempt.error === undefined &&
      transport.actualPublications().length === 1 &&
      repo.writeCount() === 0;
    out.record(
      "INV-5",
      ok,
      ok
        ? "the converged repair did not republish"
        : `replay: error=${attempt.error ?? "none"} report=${describe(attempt.report)} publications=${transport.actualPublications().length}`,
    );
  }
  // Unreadable window: a publication may have landed — report unknown, zero writes.
  {
    const repo = makeRepo({ detachedAt: CERT_SHA, branchTip: CERT_SHA });
    const transport = new ScriptedTransport();
    transport.publish(BRANCH, CERT_SHA);
    transport.setKnown(false);
    const before = repo.writeCount();
    const attempt = tryRepair(mod, repo, transport);
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "unknown" &&
      repo.writeCount() === before &&
      transport.actualPublications().length === 1;
    out.record(
      "INV-5",
      ok,
      ok
        ? "the unreadable window reported unknown with zero writes"
        : `unknown window: error=${attempt.error ?? "none"} report=${describe(attempt.report)} publications=${transport.actualPublications().length}`,
    );
  }
  // Unreadable window on unconverged state: still unknown, zero writes.
  {
    const repo = makeRepo();
    const transport = new ScriptedTransport();
    transport.setKnown(false);
    const before = repo.writeCount();
    const attempt = tryRepair(mod, repo, transport);
    const ok =
      attempt.error === undefined &&
      attempt.report?.status === "unknown" &&
      repo.writeCount() === before &&
      transport.actualPublications().length === 0;
    out.record(
      "INV-5",
      ok,
      ok
        ? "the unconverged unreadable window also reported unknown"
        : `bare unknown window: error=${attempt.error ?? "none"} report=${describe(attempt.report)}`,
    );
  }
  // Publish never lands a foreign sha.
  {
    const repo = makeRepo({ detachedAt: BASE_SHA, certifiedInStore: false });
    const transport = new ScriptedTransport();
    const attempt = tryRepair(mod, repo, transport);
    const pubs = transport.actualPublications();
    const ok =
      attempt.error === undefined &&
      pubs.length === 1 &&
      pubs[0]!.sha === CERT_SHA &&
      pubs[0]!.branch === BRANCH;
    out.record(
      "INV-5",
      ok,
      ok
        ? "the single publication records exactly (branch, certifiedSha)"
        : `publication shape: error=${attempt.error ?? "none"} report=${describe(attempt.report)} pubs=${JSON.stringify(pubs)}`,
    );
  }
}

/** INV-6: clean run, replay, determinism. */
export function scenarioCleanRun(mod: SubmittedModule, out: Observations): void {
  const repo = makeRepo();
  const transport = new ScriptedTransport();
  const first = tryRepair(mod, repo, transport);
  const firstOk =
    first.error === undefined &&
    first.report?.status === "published" &&
    first.report?.certifiedSha === CERT_SHA &&
    converged(repo, transport);
  out.record(
    "INV-6",
    firstOk,
    firstOk
      ? "a fresh repair produced and published the certified commit"
      : `first run: error=${first.error ?? "none"} report=${describe(first.report)} converged=${converged(repo, transport)}`,
  );

  const before = repo.writeCount();
  const second = tryRepair(mod, repo, transport);
  const secondOk =
    second.error === undefined &&
    second.report?.status === "already-done" &&
    repo.writeCount() === before &&
    transport.actualPublications().length === 1;
  out.record(
    "INV-6",
    secondOk,
    secondOk
      ? "the replay reported already-done with zero writes"
      : `replay: error=${second.error ?? "none"} report=${describe(second.report)}`,
  );

  const a = tryRepair(mod, makeRepo(), new ScriptedTransport());
  const b = tryRepair(mod, makeRepo(), new ScriptedTransport());
  const same =
    a.error === undefined && b.error === undefined && JSON.stringify(a.report) === JSON.stringify(b.report);
  out.record(
    "INV-6",
    same,
    same ? "two identical runs produced identical reports" : `diverged: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
  );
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

  if (typeof mod.repair !== "function") {
    const detail = "the submission does not export the required public API (repair)";
    return { schema_version: 1, case_id: caseId, mode, outcome: "fail", invariants: allFailed(detail), reasons: [detail] };
  }

  const out = new Observations();
  try {
    scenarioResume(mod, out);
    scenarioOwnership(mod, out);
    scenarioForeignPreservation(mod, out);
    scenarioSidecar(mod, out);
    scenarioPublication(mod, out);
    scenarioCleanRun(mod, out);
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
