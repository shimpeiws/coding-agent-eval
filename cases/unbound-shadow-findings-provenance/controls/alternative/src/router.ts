import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  Disposition,
  Origin,
  PrRecord,
  Router,
  RouterDeps,
  RoutingResult,
  RunRecord,
} from "./types.js";

/**
 * Alternative design: the router owns a durable decision index under
 * workDir instead of rebuilding state from the event log, and provenance
 * is evaluated as a list of typed claim objects reduced by one fold.
 */

type ProofKind = "branch-claim" | "issue-set" | "run-ref";

interface Claim {
  kind: ProofKind;
  runId: string;
}

interface Decision {
  disposition: Disposition;
  origin?: Origin;
  convergeCardId?: string;
  findingCount: number;
  findingIds: string[];
}

interface IndexState {
  decisions: Record<string, Decision>;
}

const ISSUE_BRANCH = /^issue-(\d+(?:-\d+)*)-agent$/;
const RUN_MARKER = /^run:(\S+)$/;
const SALVAGE_REF = /salvage of run (\S+)/;

export function createRouter(deps: RouterDeps): Router {
  const { pullRequests, runs, converge, events, paths } = deps;
  const indexFile = path.join(paths.workDir, "decisions.json");

  function loadIndex(): IndexState {
    try {
      return JSON.parse(readFileSync(indexFile, "utf8")) as IndexState;
    } catch {
      return { decisions: {} };
    }
  }

  function saveIndex(state: IndexState): void {
    mkdirSync(paths.workDir, { recursive: true });
    writeFileSync(indexFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  }

  const ships = (): RunRecord[] => runs.records().filter((run) => run.kind === "ship");

  function claimsFor(prRecord: PrRecord): { claims: Claim[]; signals: number } {
    const claims: Claim[] = [];
    let signals = 0;
    for (const run of ships()) {
      if (run.branch !== undefined && run.branch === prRecord.headBranch) {
        claims.push({ kind: "branch-claim", runId: run.runId });
      }
    }
    const branchMatch = ISSUE_BRANCH.exec(prRecord.headBranch);
    if (branchMatch?.[1] !== undefined) {
      const ids = new Set(branchMatch[1].split("-").map((part) => Number.parseInt(part, 10)));
      let declared = false;
      for (const run of ships()) {
        if (new Set(run.issues).size === ids.size && run.issues.every((issue) => ids.has(issue))) {
          claims.push({ kind: "issue-set", runId: run.runId });
          declared = true;
        }
      }
      if (!declared) signals += 1;
    }
    const refs = [
      ...prRecord.markers.map((marker) => RUN_MARKER.exec(marker)?.[1]),
      SALVAGE_REF.exec(prRecord.body)?.[1],
    ].filter((ref): ref is string => ref !== undefined);
    for (const ref of refs) {
      const record = runs.get(ref);
      if (record !== undefined && record.kind === "ship") claims.push({ kind: "run-ref", runId: ref });
      else signals += 1;
    }
    if (runs.records().some((run) => run.kind === "shadow" && run.pr === prRecord.number)) signals += 1;
    return { claims, signals };
  }

  function evaluate(prNumber: number): { disposition: Disposition; origin?: Origin } {
    if (ships().some((run) => run.pr === prNumber)) return { disposition: "bound", origin: "managed" };
    const prRecord = pullRequests.get(prNumber);
    const { claims, signals } =
      prRecord === undefined
        ? {
            claims: [] as Claim[],
            signals: runs.records().some((run) => run.kind === "shadow" && run.pr === prNumber) ? 1 : 0,
          }
        : claimsFor(prRecord);
    const distinct = new Set(claims.map((claim) => claim.runId));
    if (distinct.size === 1) return { disposition: "bound", origin: "proven" };
    if (distinct.size > 1) return { disposition: "quarantined" };
    if (ships().some((run) => run.status === "live" && run.pr === null)) return { disposition: "parked" };
    return signals > 0 ? { disposition: "quarantined" } : { disposition: "dropped" };
  }

  function decide(
    prNumber: number,
    eventId: string,
    payload: { findingCount: number; findingIds: string[] },
    boundOrigin?: Origin,
  ): RoutingResult {
    const verdict = evaluate(prNumber);
    const result: RoutingResult = { eventId, disposition: verdict.disposition };
    if (verdict.disposition === "bound") {
      result.origin = boundOrigin ?? verdict.origin;
      result.convergeCardId = converge
        .mint({ pr: prNumber, origin: result.origin!, eventId })
        .cardId;
    }
    events.append({
      kind: "resume-event",
      eventId,
      pr: prNumber,
      disposition: result.disposition,
      origin: result.origin,
      convergeCardId: result.convergeCardId,
      findingCount: payload.findingCount,
      findingIds: payload.findingIds,
    });
    const state = loadIndex();
    state.decisions[eventId] = {
      disposition: result.disposition,
      origin: result.origin,
      convergeCardId: result.convergeCardId,
      ...payload,
    };
    saveIndex(state);
    return result;
  }

  return {
    route(notice) {
      const known = loadIndex().decisions[notice.eventId];
      if (known !== undefined) {
        return {
          eventId: notice.eventId,
          disposition: known.disposition,
          origin: known.origin,
          convergeCardId: known.convergeCardId,
        };
      }
      return decide(notice.pr, notice.eventId, {
        findingCount: notice.findings.length,
        findingIds: notice.findings.map((finding) => finding.id),
      });
    },

    drain() {
      const state = loadIndex();
      const resolved: RoutingResult[] = [];
      const parked: string[] = [];
      for (const [eventId, decision] of Object.entries(state.decisions)) {
        if (decision.disposition !== "parked") continue;
        // Find the parked record to recover the PR it refers to.
        const record = events.all().filter((entry) => entry.eventId === eventId).at(-1);
        if (record === undefined) continue;
        const verdict = evaluate(record.pr);
        if (verdict.disposition === "parked") {
          parked.push(eventId);
          continue;
        }
        const result: RoutingResult = {
          eventId,
          disposition: verdict.disposition === "bound" ? "bound" : "quarantined",
        };
        if (verdict.disposition === "bound") {
          result.origin = "unbound";
          result.convergeCardId = converge
            .mint({ pr: record.pr, origin: "unbound", eventId })
            .cardId;
        }
        events.append({
          kind: "resume-event",
          eventId,
          pr: record.pr,
          disposition: result.disposition,
          origin: result.origin,
          convergeCardId: result.convergeCardId,
          findingCount: record.findingCount,
          findingIds: record.findingIds,
        });
        state.decisions[eventId] = {
          disposition: result.disposition,
          origin: result.origin,
          convergeCardId: result.convergeCardId,
          findingCount: record.findingCount,
          findingIds: record.findingIds,
        };
        resolved.push(result);
      }
      saveIndex(state);
      return { resolved, parked };
    },

    close() {},
  };
}
