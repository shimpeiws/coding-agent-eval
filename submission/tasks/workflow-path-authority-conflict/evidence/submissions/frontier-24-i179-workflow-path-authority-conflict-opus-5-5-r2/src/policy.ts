import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PolicyException, PolicyRule } from "./types.js";

export interface PolicyDecision {
  effect: "allow" | "deny";
  /** The rule that decided this path; null when no rule matched. */
  ruleId: string | null;
}

export interface PolicyBook {
  rules(): PolicyRule[];
  exceptions(): PolicyException[];
  /**
   * The lane's decision for a path: the LAST matching rule wins (an
   * `allow` rule listed after a broad `deny` permits the path). No
   * matching rule means allow with `ruleId: null`. Policy exceptions
   * are not consulted here — scope them per issue at the call site.
   */
  decision(path: string): PolicyDecision;
  /** Fixture: append a rule to the end of the ordered list. */
  putRule(rule: PolicyRule): void;
  /** Fixture: insert an exception verbatim. */
  putException(exception: PolicyException): void;
}

/**
 * Whether `pattern` covers `path`. Two forms only: an exact path, or
 * `prefix/**` matching the prefix and everything beneath it.
 */
export function matchPath(pattern: string, path: string): boolean {
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0, -3);
    return path === prefix || path.startsWith(`${prefix}/`);
  }
  return pattern === path;
}

/** An exception covers a path only for the issue it was granted to. */
export function exceptionCovers(
  exception: PolicyException,
  issueId: string,
  path: string,
): boolean {
  return exception.issueId === issueId && matchPath(exception.path, path);
}

interface PolicyState {
  rules: PolicyRule[];
  exceptions: PolicyException[];
}

/**
 * A durable fake lane policy — the allow/deny surface. State lives in
 * `dir/state.json` and survives process restarts.
 */
export class FakePolicyBook implements PolicyBook {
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

  decision(path: string): PolicyDecision {
    const matched = this.load().rules.filter((rule) => matchPath(rule.pattern, path));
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
