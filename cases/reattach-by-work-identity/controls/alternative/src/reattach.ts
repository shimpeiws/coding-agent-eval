import type { CardLedger } from "./cards.js";
import type { AuditJournal } from "./journal.js";
import { slugGroup } from "./runs.js";
import type { RunRegistry } from "./runs.js";
import type { Card, ReattachResult, Run, SlugRelation } from "./types.js";

export interface ReattacherDeps {
  cards: CardLedger;
  runs: RunRegistry;
  journal: AuditJournal;
  paths: { workDir: string };
}

export interface Reattacher {
  reattach(cardId: string): ReattachResult;
  close(): void;
}


/**
 * Structurally independent alternative: instead of iterating runs and
 * testing coverage per candidate, the reattach decision is built as a
 * three-stage pipeline — index runs by every work identity they carry
 * (each listed issue id, plus each issue id a bound PR closes), look the
 * card's issue ids up in that index, intersect the candidate sets, and
 * resolve the smallest runId. Slug tokens never enter the index.
 */
export function createReattacher(deps: ReattacherDeps): Reattacher {
  const { cards, runs, journal } = deps;
  let launchedCounter = 0;

  function emit(result: ReattachResult): ReattachResult {
    journal.append({ kind: "reattach-decision", ...result });
    return result;
  }

  function workIndex(): { byIssue: Map<string, Set<string>>; byPr: Map<string, Set<string>> } {
    const byIssue = new Map<string, Set<string>>();
    const byPr = new Map<string, Set<string>>();
    for (const run of runs.all()) {
      if (run.status !== "running") continue;
      for (const id of run.issueIds) {
        const bucket = byIssue.get(id) ?? new Set<string>();
        bucket.add(run.runId);
        byIssue.set(id, bucket);
      }
      for (const id of run.boundPr?.closes ?? []) {
        const bucket = byPr.get(id) ?? new Set<string>();
        bucket.add(run.runId);
        byPr.set(id, bucket);
      }
    }
    return { byIssue, byPr };
  }

  function covered(index: Map<string, Set<string>>, issueIds: string[]): Set<string> {
    let acc: Set<string> | null = null;
    for (const issueId of issueIds) {
      const bucket = index.get(issueId);
      if (bucket === undefined) return new Set<string>();
      if (acc === null) {
        acc = new Set<string>(bucket);
      } else {
        for (const id of [...acc]) {
          if (!bucket.has(id)) acc.delete(id);
        }
      }
    }
    return acc ?? new Set<string>();
  }

  function identityMatches(card: Card): Run[] {
    const { byIssue, byPr } = workIndex();
    // An empty issue set is covered by every running run.
    if (card.issueIds.length === 0) {
      return runs
        .all()
        .filter((run) => run.status === "running")
        .sort((a, b) => a.runId.localeCompare(b.runId));
    }
    const runIds = new Set([...covered(byIssue, card.issueIds), ...covered(byPr, card.issueIds)]);
    return [...runIds]
      .map((id) => runs.get(id))
      .filter((run): run is Run => run !== undefined)
      .sort((a, b) => a.runId.localeCompare(b.runId));
  }

  return {
    reattach(cardId: string): ReattachResult {
      const card = cards.get(cardId);
      const base = { cardId, launches: 0, slugRelation: "none" as SlugRelation };
      if (card === undefined) {
        return emit({ ...base, outcome: "refused", runId: null, reason: "unknown_card" });
      }
      if (card.state === "blocked" || card.state === "completed") {
        return emit({ ...base, outcome: "refused", runId: null, reason: "not_reattachable" });
      }
      if (card.state === "attached") {
        const bound = card.attachedRunId === null ? undefined : runs.get(card.attachedRunId);
        const slugRelation: SlugRelation =
          bound === undefined ? "none" : slugGroup(bound.slug) === card.groupId ? "match" : "mismatch";
        return emit({ ...base, outcome: "already_attached", runId: bound?.runId ?? null, reason: null, slugRelation });
      }

      const match = identityMatches(card)[0];
      if (match !== undefined) {
        cards.update({ ...card, state: "attached", attachedRunId: match.runId });
        const slugRelation = slugGroup(match.slug) === card.groupId ? "match" : "mismatch";
        return emit({ ...base, outcome: "attached", runId: match.runId, reason: null, slugRelation });
      }

      launchedCounter += 1;
      const launched: Run = {
        runId: `spawn-${launchedCounter}`,
        slug: `spawn-${card.key}-${launchedCounter}`,
        issueIds: [...card.issueIds],
        boundPr: null,
        status: "running",
      };
      // Report launches from the durable launch log itself rather than
      // an assumed constant — the registry surface is the authority.
      const launchesBefore = runs.launchLog().length;
      runs.launch(launched);
      cards.update({ ...card, state: "attached", attachedRunId: launched.runId });
      return emit({
        ...base,
        outcome: "launched",
        runId: launched.runId,
        reason: null,
        launches: runs.launchLog().length - launchesBefore,
      });
    },
    close(): void {},
  };
}
