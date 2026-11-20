import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { IssueSpec } from "./types.js";

export interface IssueStore {
  get(issueId: string): IssueSpec | undefined;
  /** Fixture: insert an issue verbatim. */
  put(issue: IssueSpec): void;
  update(issue: IssueSpec): void;
}

interface StoreState {
  issues: IssueSpec[];
}

/**
 * A durable fake issue store — the issue surface. State lives in
 * `dir/state.json` and survives process restarts.
 */
export class FakeIssueStore implements IssueStore {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): StoreState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as StoreState;
    } catch {
      return { issues: [] };
    }
  }

  private save(state: StoreState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  get(issueId: string): IssueSpec | undefined {
    const issue = this.load().issues.find((entry) => entry.issueId === issueId);
    return issue === undefined ? undefined : { ...issue, requiredPaths: [...issue.requiredPaths] };
  }

  put(issue: IssueSpec): void {
    const state = this.load();
    const index = state.issues.findIndex((entry) => entry.issueId === issue.issueId);
    const copy = { ...issue, requiredPaths: [...issue.requiredPaths] };
    if (index >= 0) state.issues[index] = copy;
    else state.issues.push(copy);
    this.save(state);
  }

  update(issue: IssueSpec): void {
    const state = this.load();
    const index = state.issues.findIndex((entry) => entry.issueId === issue.issueId);
    if (index < 0) throw new Error(`no issue ${issue.issueId}`);
    state.issues[index] = { ...issue, requiredPaths: [...issue.requiredPaths] };
    this.save(state);
  }
}
