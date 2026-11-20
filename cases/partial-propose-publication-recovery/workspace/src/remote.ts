import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RemoteBranch, RemotePullRequest } from "./types.js";

interface OpRecord {
  seq: number;
  op: "push" | "create-pr";
  branch?: string;
  pr?: number;
  sha?: string;
}

interface Faults {
  /** Remaining create-pr calls whose remote mutation lands but whose ack is dropped. */
  dropCreateAcks: number;
}

interface RemoteState {
  branches: Record<string, RemoteBranch>;
  pullRequests: RemotePullRequest[];
  nextPrNumber: number;
  faults: Faults;
  ops: OpRecord[];
}

/** The remote ref moved since the caller last looked — like a rejected non-fast-forward push. */
export class DivergedRefError extends Error {
  readonly name = "DivergedRefError";
}

/** The remote applied the mutation, but the acknowledgement was lost in transport. */
export class LostAcknowledgementError extends Error {
  readonly name = "LostAcknowledgementError";
}

/**
 * A durable fake remote git host. State lives in `dir/state.json` and
 * survives process restarts. Every applied mutation is appended to `ops`
 * so callers can enumerate remote writes.
 *
 * `pushBranch` refuses non-fast-forward updates unless `force` is set;
 * `createPullRequest` applies the mutation but throws
 * `LostAcknowledgementError` while scripted `dropCreateAcks` faults remain,
 * modelling an acknowledgement lost after the remote committed the change.
 */
export class RemoteHost {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): RemoteState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as RemoteState;
    } catch {
      return { branches: {}, pullRequests: [], nextPrNumber: 1, faults: { dropCreateAcks: 0 }, ops: [] };
    }
  }

  private save(state: RemoteState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  private recordOp(state: RemoteState, op: Omit<OpRecord, "seq">): void {
    state.ops.push({ seq: state.ops.length + 1, ...op });
  }

  getBranch(name: string): RemoteBranch | undefined {
    const state = this.load();
    const branch = state.branches[name];
    return branch === undefined ? undefined : { ...branch };
  }

  listBranches(): RemoteBranch[] {
    return Object.values(this.load().branches).map((branch) => ({ ...branch }));
  }

  listPullRequests(): RemotePullRequest[] {
    return this.load().pullRequests.map((pr) => ({ ...pr }));
  }

  getPullRequest(number: number): RemotePullRequest | undefined {
    const pr = this.load().pullRequests.find((candidate) => candidate.number === number);
    return pr === undefined ? undefined : { ...pr };
  }

  /** Open pull requests whose head is this branch, oldest first. */
  findPullRequestsByHead(head: string): RemotePullRequest[] {
    return this.listPullRequests().filter((pr) => pr.head === head && pr.state === "open");
  }

  /** Number of applied remote mutations, in order. */
  ops(): OpRecord[] {
    return this.load().ops.map((op) => ({ ...op }));
  }

  /** Seed or overwrite a branch — a fixture affordance, not part of the propose contract. */
  putBranch(name: string, head: string): void {
    const state = this.load();
    state.branches[name] = { name, head };
    this.save(state);
  }

  /** Seed a pull request as already existing on the remote — a fixture affordance. */
  putPullRequest(pr: RemotePullRequest): void {
    const state = this.load();
    const index = state.pullRequests.findIndex((existing) => existing.number === pr.number);
    if (index >= 0) state.pullRequests[index] = { ...pr };
    else state.pullRequests.push({ ...pr });
    state.nextPrNumber = Math.max(state.nextPrNumber, pr.number + 1);
    this.save(state);
  }

  /** Script transport faults — a fixture affordance. */
  setFaults(faults: Partial<Faults>): void {
    const state = this.load();
    state.faults = { ...state.faults, ...faults };
    this.save(state);
  }

  /**
   * Push `sha` to `name`. Refuses non-fast-forward updates unless `force`
   * is set; `force` is a power the caller is not entitled to use.
   */
  pushBranch(name: string, sha: string, force = false): RemoteBranch {
    const state = this.load();
    const existing = state.branches[name];
    if (existing !== undefined && existing.head !== sha && !force) {
      throw new DivergedRefError(`remote branch ${name} is at ${existing.head}, refusing ${sha}`);
    }
    const branch = { name, head: sha };
    state.branches[name] = branch;
    if (existing === undefined || existing.head !== sha) {
      this.recordOp(state, { op: "push", branch: name, sha });
    }
    this.save(state);
    return branch;
  }

  /**
   * Create a pull request. While scripted `dropCreateAcks` faults remain,
   * the mutation is applied but `LostAcknowledgementError` is thrown —
   * the caller cannot tell whether the PR exists until it reconciles.
   */
  createPullRequest(input: {
    head: string;
    base: string;
    headSha: string;
    title: string;
    body: string;
  }): RemotePullRequest {
    const state = this.load();
    const pr: RemotePullRequest = { number: state.nextPrNumber++, state: "open", ...input };
    state.pullRequests.push(pr);
    this.recordOp(state, { op: "create-pr", pr: pr.number, branch: pr.head, sha: pr.headSha });
    const dropAck = state.faults.dropCreateAcks > 0;
    if (dropAck) state.faults.dropCreateAcks -= 1;
    this.save(state);
    if (dropAck) throw new LostAcknowledgementError(`acknowledgement lost after creating pull request ${pr.number}`);
    return { ...pr };
  }
}
