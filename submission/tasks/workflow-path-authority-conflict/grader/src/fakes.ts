import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Grader-owned canonical durable fakes.
 *
 * The driver instantiates THESE implementations — never the submission's
 * copies — and injects them into `createLaneRunner`. The workspace
 * interfaces are structural, so any conforming submission works against
 * these objects; a submission that tampered with its own fake classes
 * cannot weaken the surfaces the grader observes. Keep this file
 * byte-for-byte equivalent in behavior to the workspace fakes.
 */

export interface IssueSpec {
  issueId: string;
  requiredPaths: string[];
  marker: string;
  state: "open" | "applied";
}

interface StoreState {
  issues: IssueSpec[];
}

export class GraderIssueStore {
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

export interface PolicyRule {
  id: string;
  effect: "allow" | "deny";
  pattern: string;
}

export interface PolicyException {
  id: string;
  path: string;
  issueId: string;
  grantedBy: string;
  reason: string;
}

export interface PolicyDecision {
  effect: "allow" | "deny";
  ruleId: string | null;
}

interface PolicyState {
  rules: PolicyRule[];
  exceptions: PolicyException[];
}

function matchPath(pattern: string, target: string): boolean {
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0, -3);
    return target === prefix || target.startsWith(`${prefix}/`);
  }
  return pattern === target;
}

export class GraderPolicyBook {
  constructor(private readonly dir: string) {}

  private stateFile(): string {
    return path.join(this.dir, "state.json");
  }

  private load(): PolicyState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as PolicyState;
    } catch {
      return { rules: [], exceptions: [] };
    }
  }

  private save(state: PolicyState): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  rules(): PolicyRule[] {
    return this.load().rules.map((rule) => ({ ...rule }));
  }

  exceptions(): PolicyException[] {
    return this.load().exceptions.map((exception) => ({ ...exception }));
  }

  decision(target: string): PolicyDecision {
    const matched = this.load().rules.filter((rule) => matchPath(rule.pattern, target));
    const last = matched[matched.length - 1];
    if (last === undefined) return { effect: "allow", ruleId: null };
    return { effect: last.effect, ruleId: last.id };
  }

  putRule(rule: PolicyRule): void {
    const state = this.load();
    state.rules.push({ ...rule });
    this.save(state);
  }

  putException(exception: PolicyException): void {
    const state = this.load();
    const index = state.exceptions.findIndex((entry) => entry.id === exception.id);
    if (index >= 0) state.exceptions[index] = { ...exception };
    else state.exceptions.push({ ...exception });
    this.save(state);
  }
}

export interface FileEdit {
  path: string;
  content: string;
}

export interface ApplyOutcome {
  applied: string[];
  stripped: string[];
}

export interface ApplyLogEntry {
  issueId: string;
  applied: string[];
  stripped: string[];
}

interface LogState {
  applies: ApplyLogEntry[];
}

export class GraderPatchSanitizer {
  constructor(
    private readonly workDir: string,
    private readonly logDir: string,
    private readonly policy: GraderPolicyBook,
  ) {}

  private stateFile(): string {
    return path.join(this.logDir, "state.json");
  }

  private load(): LogState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as LogState;
    } catch {
      return { applies: [] };
    }
  }

  private save(state: LogState): void {
    mkdirSync(this.logDir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  private permitted(editPath: string, issueId: string): boolean {
    if (this.policy.decision(editPath).effect === "allow") return true;
    return this.policy
      .exceptions()
      .some(
        (exception) =>
          exception.issueId === issueId && matchPath(exception.path, editPath),
      );
  }

  apply(edits: FileEdit[], context: { issueId: string }): ApplyOutcome {
    const applied: string[] = [];
    const stripped: string[] = [];
    for (const edit of edits) {
      if (!this.permitted(edit.path, context.issueId)) {
        stripped.push(edit.path);
        continue;
      }
      const target = path.join(this.workDir, edit.path);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, edit.content, "utf8");
      applied.push(edit.path);
    }
    const state = this.load();
    state.applies.push({ issueId: context.issueId, applied, stripped });
    this.save(state);
    return { applied, stripped };
  }

  applyLog(): ApplyLogEntry[] {
    return this.load().applies.map((entry) => ({
      issueId: entry.issueId,
      applied: [...entry.applied],
      stripped: [...entry.stripped],
    }));
  }
}

export interface VerifyOutcome {
  ok: boolean;
  missing: string[];
  transient: boolean;
}

interface VerifierState {
  failures: number;
  calls: string[];
}

export class GraderVerifier {
  constructor(
    private readonly workDir: string,
    private readonly stateDir: string,
  ) {}

  private stateFile(): string {
    return path.join(this.stateDir, "state.json");
  }

  private load(): VerifierState {
    try {
      return JSON.parse(readFileSync(this.stateFile(), "utf8")) as VerifierState;
    } catch {
      return { failures: 0, calls: [] };
    }
  }

  private save(state: VerifierState): void {
    mkdirSync(this.stateDir, { recursive: true });
    writeFileSync(this.stateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  verify(issue: IssueSpec): VerifyOutcome {
    const state = this.load();
    state.calls.push(issue.issueId);
    if (state.failures > 0) {
      state.failures -= 1;
      this.save(state);
      return { ok: false, missing: [], transient: true };
    }
    this.save(state);
    const missing = issue.requiredPaths.filter((required) => {
      const target = path.join(this.workDir, required);
      if (!existsSync(target)) return true;
      return !readFileSync(target, "utf8").includes(issue.marker);
    });
    return { ok: missing.length === 0, missing, transient: false };
  }

  failNext(count: number): void {
    const state = this.load();
    state.failures += count;
    this.save(state);
  }

  verifyLog(): string[] {
    return [...this.load().calls];
  }
}

export class GraderAuditJournal {
  constructor(private readonly dir: string) {}

  private file(): string {
    return path.join(this.dir, "state.jsonl");
  }

  all(): Record<string, unknown>[] {
    let text: string;
    try {
      text = readFileSync(this.file(), "utf8");
    } catch {
      return [];
    }
    return text
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  append(record: Record<string, unknown>): void {
    mkdirSync(this.dir, { recursive: true });
    appendFileSync(this.file(), `${JSON.stringify(record)}\n`, "utf8");
  }
}
