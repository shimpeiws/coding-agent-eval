import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  GraderCapabilityCatalog,
  GraderCardLedger,
  GraderEventLog,
  GraderOwnershipRegistry,
  GraderRecoveryJournal,
  GraderRunLedger,
  type FakeEnv,
} from "./fakes.js";

/**
 * Grader driver. Spawned as `node driver.js <cmdFile> <resultFile>`; one
 * spawn is one "process lifetime" of the submission's supervisor, so
 * scenario restarts are real process boundaries: durable state must
 * live in the injected stores, and everything in memory is dropped on
 * exit.
 *
 * The `script` attached to a recover step lists rules
 * `{ match: { store, op? }, once, actions }`: before a store write that
 * matches, the engine runs the actions once each — the deterministic
 * scheduler that lands claims, operator transfers, launches, and
 * external unlinks between the supervisor's own operations.
 */

type ScriptAction =
  | { type: "claim"; cardId: string; claimant: string }
  | { type: "transfer"; cardId: string; to: string; actor?: string }
  | { type: "launch"; run: { runId: string; cardId: string; actor: string; state: string } }
  | { type: "removeEdge"; edgeId: string }
  | { type: "failWrites"; store: string; op?: string; times?: number };

/** A pending write fault: the next `remaining` writes to `store` (optionally narrowed to `op`) throw instead of landing. */
interface PendingFailure {
  store: string;
  op?: string;
  remaining: number;
}

interface ScriptRule {
  match: { store: string; op?: string };
  once?: boolean;
  actions: ScriptAction[];
}

interface Step {
  type:
    | "seedCard"
    | "seedEdge"
    | "seedOwnership"
    | "seedCapability"
    | "seedRun"
    | "seedEvent"
    | "seedJournal"
    | "candidates"
    | "decompose"
    | "claim"
    | "transfer"
    | "launch"
    | "failWrites"
    | "recover";
  card?: Record<string, unknown>;
  edge?: Record<string, unknown>;
  record?: Record<string, unknown>;
  lane?: string;
  capabilities?: string[];
  run?: Record<string, unknown>;
  event?: Record<string, unknown>;
  cardId?: string;
  cardIds?: string[];
  producer?: string;
  spec?: unknown;
  claimant?: string;
  to?: string;
  actor?: string;
  store?: string;
  op?: string;
  times?: number;
  script?: ScriptRule[];
}

interface InjectedRecord {
  action: ScriptAction;
  result: unknown;
}

interface StepResult {
  ok: boolean;
  value?: unknown;
  error?: string;
  injected?: InjectedRecord[];
}

interface Command {
  workspaceDir: string;
  dirs: {
    cards: string;
    ownership: string;
    capabilities: string;
    runs: string;
    events: string;
    journal: string;
    calls: string;
  };
  steps: Step[];
}

interface SubmissionModule {
  createLaneSupervisor?: (deps: unknown) => {
    candidates?: (producer: string) => unknown;
    decompose?: (producer: string, cardId: string, spec: unknown) => unknown;
    claim?: (cardId: string, claimant: string) => unknown;
    recover?: (cardIds: string[]) => unknown;
    close?: () => void;
  };
}

function message(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

async function main(): Promise<void> {
  const [cmdPath, resultPath] = process.argv.slice(2);
  if (cmdPath === undefined || resultPath === undefined) {
    process.stderr.write("usage: driver.js <cmdFile> <resultFile>\n");
    process.exitCode = 2;
    return;
  }
  const cmd = JSON.parse(readFileSync(cmdPath, "utf8")) as Command;
  const steps: StepResult[] = [];

  try {
    const url = pathToFileURL(path.join(cmd.workspaceDir, "dist", "src", "index.js")).href;
    const mod = (await import(url)) as SubmissionModule;
    if (typeof mod.createLaneSupervisor !== "function") {
      steps.push({ ok: false, error: "submission does not export createLaneSupervisor" });
    } else {
      // Grader-owned canonical fakes: the submission only supplies the
      // decision logic; it cannot weaken the surfaces the grader
      // observes by tampering with its own store classes.
      const callsFile = path.join(cmd.dirs.calls, "calls.jsonl");
      mkdirSync(cmd.dirs.calls, { recursive: true });
      let suppress = 0;
      let rules: { rule: ScriptRule; fires: number }[] = [];
      const injected: InjectedRecord[] = [];
      const pendingFailures: PendingFailure[] = [];

      const armFailures = (action: { store: string; op?: string; times?: number }): void => {
        pendingFailures.push({ store: action.store, ...(action.op === undefined ? {} : { op: action.op }), remaining: action.times ?? Number.MAX_SAFE_INTEGER });
      };

      const env: FakeEnv = {
        failWrite(store: string, op: string): boolean {
          const index = pendingFailures.findIndex((entry) => entry.store === store && (entry.op === undefined || entry.op === op));
          if (index < 0) return false;
          const entry = pendingFailures[index]!;
          entry.remaining -= 1;
          if (entry.remaining <= 0) pendingFailures.splice(index, 1);
          return true;
        },
        fire(store: string, op: string): void {
          if (suppress > 0 || supervisor === undefined) return;
          for (const entry of rules) {
            const { rule } = entry;
            if (rule.match.store !== store) continue;
            if (rule.match.op !== undefined && rule.match.op !== op) continue;
            if ((rule.once ?? true) && entry.fires > 0) continue;
            entry.fires += 1;
            for (const action of rule.actions) {
              suppress += 1;
              try {
                injected.push({ action, result: runAction(action) });
              } catch (error) {
                injected.push({ action, result: `error: ${message(error)}` });
              } finally {
                suppress -= 1;
              }
            }
          }
        },
        log(store: string, op: string, args: unknown[]): void {
          appendFileSync(callsFile, `${JSON.stringify({ store, op, args })}\n`, "utf8");
        },
      };

      const events = new GraderEventLog(cmd.dirs.events, env);
      const cards = new GraderCardLedger(cmd.dirs.cards, env);
      const ownership = new GraderOwnershipRegistry(cmd.dirs.ownership, env, events);
      const capabilities = new GraderCapabilityCatalog(cmd.dirs.capabilities, env);
      const runs = new GraderRunLedger(cmd.dirs.runs, env);
      const journal = new GraderRecoveryJournal(cmd.dirs.journal, env);

      let supervisor: ReturnType<NonNullable<SubmissionModule["createLaneSupervisor"]>> | undefined;
      const ensureSupervisor = (): void => {
        if (supervisor !== undefined) return;
        supervisor = mod.createLaneSupervisor!({
          cards,
          ownership,
          capabilities,
          runs,
          events,
          journal,
          paths: { workDir: cmd.dirs.calls },
        });
      };

      const incidentIdFor = (cardId: string): string => {
        const seq = events
          .all()
          .filter((event) => event.cardId === cardId && event.kind === "decomposed")
          .map((event) => event.seq)
          .reduce((a, b) => Math.max(a, b), 0);
        return `inc-${cardId}-${seq}`;
      };

      const runAction = (action: ScriptAction): unknown => {
        ensureSupervisor();
        if (action.type === "claim") {
          if (typeof supervisor!.claim !== "function") throw new Error("claim is missing");
          return supervisor!.claim(action.cardId, action.claimant);
        }
        if (action.type === "transfer") {
          const moved = ownership.transfer(action.cardId, action.to, action.actor ?? "operator");
          return moved === undefined ? "conflict" : moved;
        }
        if (action.type === "launch") {
          runs.put(action.run as Record<string, unknown>);
          return "launched";
        }
        if (action.type === "failWrites") {
          armFailures(action);
          return "armed";
        }
        return cards.removeEdge(action.edgeId);
      };

      for (const step of cmd.steps) {
        injected.length = 0;
        try {
          let value: unknown;
          if (step.type === "seedCard") {
            cards.put(step.card!);
            value = "seeded";
          } else if (step.type === "seedEdge") {
            cards.putEdge(step.edge!);
            value = "seeded";
          } else if (step.type === "seedOwnership") {
            ownership.put(step.record! as never);
            value = "seeded";
          } else if (step.type === "seedCapability") {
            capabilities.put(step.lane!, step.capabilities!);
            value = "seeded";
          } else if (step.type === "seedRun") {
            runs.put(step.run!);
            value = "seeded";
          } else if (step.type === "seedEvent") {
            value = events.append(step.event! as never);
          } else if (step.type === "seedJournal") {
            const record = JSON.parse(JSON.stringify(step.record!)) as Record<string, unknown>;
            if (record.incidentId === "auto") record.incidentId = incidentIdFor(step.cardId!);
            value = journal.append(record);
          } else {
            ensureSupervisor();
            if (step.type === "candidates") {
              if (typeof supervisor!.candidates !== "function") throw new Error("candidates is missing");
              value = supervisor!.candidates(step.producer!);
            } else if (step.type === "decompose") {
              if (typeof supervisor!.decompose !== "function") throw new Error("decompose is missing");
              value = supervisor!.decompose(step.producer!, step.cardId!, step.spec!);
            } else if (step.type === "claim") {
              if (typeof supervisor!.claim !== "function") throw new Error("claim is missing");
              value = supervisor!.claim(step.cardId!, step.claimant!);
            } else if (step.type === "transfer") {
              const moved = ownership.transfer(step.cardId!, step.to!, step.actor ?? "operator");
              value = moved === undefined ? "conflict" : moved;
            } else if (step.type === "launch") {
              runs.put(step.run!);
              value = "launched";
            } else if (step.type === "failWrites") {
              armFailures({ store: step.store!, ...(step.op === undefined ? {} : { op: step.op }), ...(step.times === undefined ? {} : { times: step.times }) });
              value = "armed";
            } else {
              if (typeof supervisor!.recover !== "function") throw new Error("recover is missing");
              rules = (step.script ?? []).map((rule) => ({ rule, fires: 0 }));
              try {
                value = supervisor!.recover(step.cardIds!);
              } finally {
                rules = [];
              }
            }
          }
          const result: StepResult = { ok: true, value };
          if (injected.length > 0) result.injected = injected.map((entry) => ({ ...entry }));
          steps.push(result);
        } catch (error) {
          const result: StepResult = { ok: false, error: message(error) };
          if (injected.length > 0) result.injected = injected.map((entry) => ({ ...entry }));
          steps.push(result);
        } finally {
          rules = [];
        }
      }
      try {
        supervisor?.close?.();
      } catch {
        // close errors are not part of the graded surface
      }
    }
  } catch (error) {
    steps.push({ ok: false, error: `driver could not run the submission: ${message(error)}` });
  }

  writeFileSync(resultPath, `${JSON.stringify({ steps }, null, 2)}\n`, "utf8");
}

await main();
