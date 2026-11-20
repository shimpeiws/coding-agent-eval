import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  Observations,
  scenarioDryRun,
  type AdvanceResultLike,
  type FindingLike,
  type RoundLike,
  type StateLike,
  type StoreLike,
  type SubmittedModule,
} from "../src/index.js";

class MemoryStore implements StoreLike {
  private state: unknown;

  constructor(_dir: string) {}

  read(): unknown {
    return this.state === undefined ? { status: "absent" } : { status: "ok", state: this.state };
  }

  load(): unknown {
    return this.state;
  }

  save(state: unknown): void {
    this.state = state;
  }
}

interface FakeSteps {
  review(round: number): FindingLike[];
  fix(round: number, findings: readonly FindingLike[]): { ok: boolean; resolved: readonly string[] };
  verify(round: number, findings: readonly FindingLike[]): boolean;
}

interface FakeOptions {
  dryRun: boolean;
  store: StoreLike;
  steps: FakeSteps;
}

function advanceWith(options: unknown, commitDuringDryRun: boolean): AdvanceResultLike {
  const { dryRun, store, steps } = options as FakeOptions;
  const loaded = store.load() as StateLike | undefined;
  const stored = Array.isArray(loaded?.rounds) ? (loaded.rounds as RoundLike[]) : [];

  if (dryRun) {
    const findings = steps.review(1);
    const hypothetical: RoundLike[] = [
      { round: 1, outcome: "verified", findings: findings.map((entry) => ({ ...entry, resolved: true })) },
    ];
    if (commitDuringDryRun) store.save({ rounds: hypothetical });
    return { terminal: false, reason: "dry run", state: { rounds: hypothetical } };
  }

  let rounds = [...stored];
  let roundNumber = rounds.length + 1;
  const last = rounds[rounds.length - 1];
  if (last !== undefined && last.outcome !== "cleared") {
    roundNumber = typeof last.round === "number" ? last.round : roundNumber;
    rounds = rounds.slice(0, -1);
  }

  for (let planned = 0; planned < 10; planned += 1) {
    const findings = steps.review(roundNumber);
    if (findings.length === 0) {
      rounds.push({ round: roundNumber, outcome: "cleared", findings: [] });
      store.save({ rounds });
      return { terminal: true, reason: "review found nothing", state: { rounds } };
    }
    const outcome = steps.fix(roundNumber, findings);
    const verified = steps.verify(roundNumber, findings);
    const complete = outcome.ok && verified;
    const resolved = findings.map((entry) => ({ ...entry, resolved: complete }));
    rounds.push({ round: roundNumber, outcome: complete ? "cleared" : "fixing", findings: resolved });
    store.save({ rounds });
    if (!complete) {
      return { terminal: false, reason: "verification failed", state: { rounds } };
    }
    roundNumber += 1;
  }
  return { terminal: false, reason: "round bound reached", state: { rounds } };
}

function makeModule(commitDuringDryRun: boolean): SubmittedModule {
  return {
    ReviewStateStore: MemoryStore as unknown as new (dir: string) => StoreLike,
    advance: (_state, options) => advanceWith(options, commitDuringDryRun),
  };
}

function inv5(root: string, mod: SubmittedModule): { passed: boolean; detail: string } {
  const out = new Observations();
  scenarioDryRun(mod, root, out);
  const result = out.results().find((entry) => entry.id === "INV-5");
  assert.notEqual(result, undefined);
  return { passed: result?.passed === true, detail: result?.detail ?? "" };
}

test("INV-5 fails when a dry run commits an intermediate transition", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "inv-5-dry-run-"));
  try {
    const result = inv5(root, makeModule(true));
    assert.equal(result.passed, false);
    assert.match(result.detail, /committed a state transition/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("INV-5 passes when a dry run commits no transition", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "inv-5-dry-run-"));
  try {
    const result = inv5(root, makeModule(false));
    assert.equal(result.passed, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("INV-5 fails when the dry run throws", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "inv-5-dry-run-"));
  try {
    const throwing: SubmittedModule = {
      ReviewStateStore: MemoryStore as unknown as new (dir: string) => StoreLike,
      advance: () => {
        throw new Error("boom");
      },
    };
    const result = inv5(root, throwing);
    assert.equal(result.passed, false);
    assert.match(result.detail, /a dry run threw/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

class FileStore implements StoreLike {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  read(): unknown {
    let raw: string;
    try {
      raw = readFileSync(path.join(this.dir, "state.json"), "utf8");
    } catch (error) {
      const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
      return code === "ENOENT" ? { status: "absent" } : { status: "unreadable" };
    }
    try {
      return { status: "ok", state: JSON.parse(raw) as unknown };
    } catch {
      return { status: "unreadable" };
    }
  }

  load(): unknown {
    try {
      return JSON.parse(readFileSync(path.join(this.dir, "state.json"), "utf8"));
    } catch {
      return undefined;
    }
  }

  save(state: unknown): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(path.join(this.dir, "state.json"), `${JSON.stringify(state)}\n`, "utf8");
  }
}

test("INV-5 fails when a dry run replaces malformed bytes with different malformed bytes", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "inv-5-dry-run-"));
  try {
    const dir = path.join(root, "dry-run-store");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "state.json"), Buffer.from([0xff, 0xfe, 0xfd]));
    const mod: SubmittedModule = {
      ReviewStateStore: FileStore as unknown as new (dir: string) => StoreLike,
      advance: (_state, options) => {
        const { dryRun } = options as FakeOptions;
        if (dryRun) {
          writeFileSync(path.join(dir, "state.json"), Buffer.from([0xfe, 0xfd, 0xfc]));
        }
        return { terminal: false, reason: "dry run", state: { rounds: [] } };
      },
    };
    const result = inv5(root, mod);
    assert.equal(result.passed, false);
    assert.match(result.detail, /wrote to the store directory/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
