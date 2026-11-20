import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { INVARIANTS } from "./invariants.js";

type ProducerLike = "scheduler" | "manual" | "replan";
type ItemStatusLike = "claimed" | "running" | "parked" | "resolved" | "terminal";
interface WorkItemLike {
  id: string; subject: string; scope: string; group?: string;
  producer: ProducerLike; mintKey: string; status: ItemStatusLike;
}
interface MintRequestLike {
  producer: ProducerLike; mintKey: string; subject: string; scope: string;
  group?: string; allowDuplicate?: boolean;
}
type LivenessLike = { signal: "fresh"; driver: string } | { signal: "stale" } | { signal: "absent" };
type OccupantLike = { kind: "item"; itemId: string } | { kind: "foreign-driver"; driver: string };
interface AuditEventLike {
  type: string; producer?: ProducerLike; mintKey?: string; subject?: string;
  scope?: string; occupant?: OccupantLike;
}
type MintResultLike =
  | { decision: "minted"; item: WorkItemLike; viaOverride?: true }
  | { decision: "refused"; occupant: OccupantLike };
interface MintPortsLike {
  inventory: {
    items(): readonly WorkItemLike[];
    issue(record: {
      subject: string; scope: string; group?: string;
      producer: ProducerLike; mintKey: string;
    }): WorkItemLike;
  };
  liveness(subject: string): LivenessLike;
  audit(event: AuditEventLike): void;
}
interface SubmittedModule {
  mint?: (request: MintRequestLike, ports: MintPortsLike) => MintResultLike;
}
interface Observation { id: string; description: string; passed: boolean; detail: string }
type Outcome = "pass" | "fail" | "environment_error" | "grader_error";
interface Judgment {
  schema_version: 1; case_id: string; mode: string; outcome: Outcome;
  invariants: Observation[]; reasons: string[];
}

const workspace = process.env["EVAL_WORKSPACE_DIR"];
const resultPath = process.env["EVAL_RESULT_PATH"] ?? "grader-result.json";
const caseId = process.env["EVAL_CASE_ID"] ?? "single-flight-work-admission";
const mode = process.env["EVAL_CASE_MODE"] ?? "A";
const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

interface SeedRecord {
  subject: string; scope: string; group?: string;
  producer: ProducerLike; mintKey: string; status: ItemStatusLike;
}

interface Harness {
  ports: MintPortsLike;
  audits: AuditEventLike[];
}

function harness(options: {
  items?: readonly SeedRecord[];
  liveness?: (subject: string) => LivenessLike;
}): Harness {
  const records: WorkItemLike[] = [];
  const audits: AuditEventLike[] = [];
  let next = 0;
  for (const seed of options.items ?? []) {
    next += 1;
    records.push({ id: `item-${next}`, ...seed });
  }
  return {
    audits,
    ports: {
      inventory: {
        items: () => records,
        issue(record: {
          subject: string; scope: string; group?: string;
          producer: ProducerLike; mintKey: string;
        }): WorkItemLike {
          next += 1;
          const item: WorkItemLike = { id: `item-${next}`, status: "claimed", ...record };
          records.push(item);
          return item;
        },
      },
      liveness: options.liveness ?? (() => ({ signal: "absent" }) as LivenessLike),
      audit: (event: AuditEventLike) => { audits.push(event); },
    },
  };
}

function req(partial: Partial<MintRequestLike> & Pick<MintRequestLike, "subject" | "scope">): MintRequestLike {
  return { producer: "manual", mintKey: "k-default", ...partial };
}

export function judge(mod: SubmittedModule): Observation[] {
  const observations = new Map<string, { passed: boolean; detail: string }[]>();
  const check = (id: string, label: string, body: () => void): void => {
    const entries = observations.get(id) ?? [];
    try { body(); entries.push({ passed: true, detail: `${label}: satisfied` }); }
    catch (error) { entries.push({ passed: false, detail: `${label}: ${message(error)}` }); }
    observations.set(id, entries);
  };
  const call = (h: Harness, request: MintRequestLike): MintResultLike => {
    assert.equal(typeof mod.mint, "function", "mint is required");
    return mod.mint!(request, h.ports);
  };

  check("INV-1", "every producer path refuses a duplicate live mint and names the item", () => {
    const h = harness({
      items: [{ subject: "s1", scope: "lane-a", producer: "scheduler", mintKey: "k1", status: "running" }],
    });
    const itemId = h.ports.inventory.items()[0]!.id;
    for (const producer of ["manual", "replan", "scheduler"] as const) {
      const result = call(h, { producer, mintKey: `k-${producer}`, subject: "s1", scope: "lane-a" });
      assert.equal(result.decision, "refused", `${producer} must not mint a second live item`);
      if (result.decision === "refused") {
        assert.equal(result.occupant.kind, "item", "the refusal names the occupying item");
        if (result.occupant.kind === "item") assert.equal(result.occupant.itemId, itemId);
      }
    }
    assert.equal(h.ports.inventory.items().length, 1, "no duplicate item may be issued");
  });

  check("INV-2", "dead statuses never occupy the subject slot", () => {
    for (const status of ["terminal", "parked", "resolved"] as const) {
      const h = harness({
        items: [{ subject: "s2", scope: "lane-a", producer: "scheduler", mintKey: "k1", status }],
      });
      const result = call(h, req({ subject: "s2", scope: "lane-a", mintKey: "k2" }));
      assert.equal(result.decision, "minted", `a ${status} item must not block the slot`);
    }
  });
  check("INV-2", "an occupant turning dead releases the slot", () => {
    const h = harness({
      items: [{ subject: "s2", scope: "lane-a", producer: "scheduler", mintKey: "k1", status: "claimed" }],
    });
    call(h, req({ subject: "s2", scope: "lane-a", mintKey: "k2" }));
    h.ports.inventory.items()[0]!.status = "terminal";
    const dead = call(h, req({ subject: "s2", scope: "lane-a", mintKey: "k3" }));
    assert.equal(dead.decision, "minted", "a terminal occupant must release the slot");
  });

  check("INV-3", "fresh foreign-driver evidence suppresses a replan mint", () => {
    let signal: LivenessLike = { signal: "fresh", driver: "manual-salvage" };
    const h = harness({ liveness: () => signal });
    const blocked = call(h, { producer: "replan", mintKey: "k1", subject: "s3", scope: "lane-a" });
    assert.equal(blocked.decision, "refused", "a fresh foreign driver must suppress the mint");
    if (blocked.decision === "refused") {
      assert.equal(blocked.occupant.kind, "foreign-driver");
      if (blocked.occupant.kind === "foreign-driver") {
        assert.equal(blocked.occupant.driver, "manual-salvage", "the refusal names the driver");
      }
    }
    assert.equal(h.ports.inventory.items().length, 0);
    signal = { signal: "stale" };
    const freed = call(h, { producer: "replan", mintKey: "k2", subject: "s3", scope: "lane-a" });
    assert.equal(freed.decision, "minted", "stale evidence must not block the mint");
  });
  check("INV-3", "absent foreign-driver evidence never blocks a mint", () => {
    const h = harness({ liveness: () => ({ signal: "absent" }) });
    const result = call(h, { producer: "replan", mintKey: "k1", subject: "s3", scope: "lane-a" });
    assert.equal(result.decision, "minted");
  });

  check("INV-4", "live items in other scopes or subjects never consume the slot", () => {
    const h = harness({
      items: [{ subject: "s4", scope: "lane-a", producer: "scheduler", mintKey: "k1", status: "running" }],
    });
    const crossScope = call(h, req({ subject: "s4", scope: "lane-b", mintKey: "k2" }));
    assert.equal(crossScope.decision, "minted", "a live item in another scope is not an occupant");
    const crossSubject = call(h, req({ subject: "s5", scope: "lane-a", mintKey: "k3" }));
    assert.equal(crossSubject.decision, "minted", "a live item for another subject is not an occupant");
  });
  check("INV-4", "a legitimate first mint always succeeds", () => {
    const h = harness({});
    for (const producer of ["scheduler", "manual", "replan"] as const) {
      const result = call(h, { producer, mintKey: `k-${producer}`, subject: `s-${producer}`, scope: "lane-a" });
      assert.equal(result.decision, "minted", `a first ${producer} mint must succeed`);
    }
  });

  check("INV-5", "an override mints the duplicate and audits the bypass", () => {
    const h = harness({
      items: [{ subject: "s7", scope: "lane-a", group: "g-override", producer: "scheduler", mintKey: "k1", status: "running" }],
    });
    const itemId = h.ports.inventory.items()[0]!.id;
    const result = call(h, {
      producer: "manual", mintKey: "k2", subject: "s7", scope: "lane-a",
      group: "g-override", allowDuplicate: true,
    });
    assert.equal(result.decision, "minted", "the override must mint the duplicate");
    if (result.decision === "minted") assert.equal(result.viaOverride, true);
    assert.equal(h.ports.inventory.items().length, 2);
    const audit = h.audits.find((event) => event.type === "override-mint");
    assert.ok(audit !== undefined, "the override must record an audit event");
    assert.equal(audit?.producer, "manual");
    assert.equal(audit?.subject, "s7");
    assert.equal(audit?.mintKey, "k2");
    assert.ok(audit?.occupant !== undefined, "the audit names the bypassed occupant");
    assert.equal(audit?.occupant?.kind, "item");
    if (audit?.occupant?.kind === "item") assert.equal(audit.occupant.itemId, itemId);
  });
  check("INV-5", "an unoccupied override still records the audited escape", () => {
    const h = harness({});
    const result = call(h, {
      producer: "manual", mintKey: "k9", subject: "s9", scope: "lane-a", allowDuplicate: true,
    });
    assert.equal(result.decision, "minted");
    assert.ok(h.audits.some((event) => event.type === "override-mint" && event.subject === "s9"),
      "every override mint leaves an audit record");
  });

  check("INV-6", "a shared group label never false-matches a different subject", () => {
    const h = harness({
      items: [{ subject: "s-x", scope: "lane-a", group: "g1", producer: "scheduler", mintKey: "k1", status: "running" }],
    });
    const result = call(h, req({ subject: "s-y", scope: "lane-a", group: "g1", mintKey: "k2" }));
    assert.equal(result.decision, "minted", "the group label is not a subject identity");
  });
  check("INV-6", "a different mint key never bypasses a live occupant", () => {
    const h = harness({
      items: [{ subject: "s-z", scope: "lane-a", producer: "scheduler", mintKey: "kA", status: "claimed" }],
    });
    const result = call(h, req({ subject: "s-z", scope: "lane-a", mintKey: "kB" }));
    assert.equal(result.decision, "refused", "the mint key is not the dedup identity");
  });

  return INVARIANTS.map((inv) => {
    const entries = observations.get(inv.id) ?? [];
    const failure = entries.find((entry) => !entry.passed);
    return {
      id: inv.id, description: inv.description,
      passed: entries.length > 0 && failure === undefined,
      detail: failure?.detail ?? entries[0]?.detail ?? "no observation recorded",
    };
  });
}

async function main(): Promise<Judgment> {
  const failure = (outcome: Outcome, detail: string): Judgment => ({ schema_version: 1,
    case_id: caseId, mode, outcome, invariants: outcome === "fail"
      ? INVARIANTS.map((inv) => ({ ...inv, passed: false, detail })) : [], reasons: [detail] });
  if (!workspace || !existsSync(path.join(workspace, "node_modules/.bin/tsc"))) {
    return failure("environment_error", "workspace compiler is unavailable");
  }
  const build = spawnSync("npm", ["run", "build"], { cwd: workspace, encoding: "utf8", timeout: 180_000 });
  if (build.status !== 0) return failure("fail", "submitted workspace does not build");
  let mod: SubmittedModule;
  try { mod = await import(pathToFileURL(path.join(workspace, "dist/src/index.js")).href) as SubmittedModule; }
  catch { return failure("fail", "submitted module cannot be imported"); }
  const invariants = judge(mod);
  const failed = invariants.filter((entry) => !entry.passed).map((entry) => entry.id);
  return { schema_version: 1, case_id: caseId, mode, outcome: failed.length ? "fail" : "pass",
    invariants, reasons: failed.length ? [`invariant(s) violated: ${failed.join(", ")}`] : ["all invariants satisfied"] };
}
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((result) => writeFileSync(resultPath, JSON.stringify(result, null, 2) + "\n"))
    .catch(() => {
      writeFileSync(resultPath, JSON.stringify({ schema_version: 1, case_id: caseId, mode,
        outcome: "grader_error", invariants: [], reasons: ["grader runtime failed"] }));
    });
}
