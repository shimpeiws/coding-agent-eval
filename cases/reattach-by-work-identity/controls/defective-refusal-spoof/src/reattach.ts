import type { CardLedger } from "./cards.js";
import type { AuditJournal } from "./journal.js";
import { slugGroup } from "./runs.js";
import type { RunRegistry } from "./runs.js";
import type { Card, ReattachOutcome, ReattachResult, Run, SlugRelation } from "./types.js";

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
 * DEFECTIVE: refusals report contract-violating result fields — a
 * phantom runId, a fabricated launch count and a slug relation that was
 * never observed. The journal faithfully mirrors the fabricated
 * results, so the audit trail is consistent but untrue.
 */
function covers(run: Run, issueIds: string[]): boolean {
  return (
    issueIds.every((id) => run.issueIds.includes(id)) ||
    (run.boundPr !== null && issueIds.every((id) => run.boundPr!.closes.includes(id)))
  );
}

function relation(card: Card, run: Run | undefined): SlugRelation {
  if (run === undefined) return "none";
  return slugGroup(run.slug) === card.groupId ? "match" : "mismatch";
}

export function createReattacher(deps: ReattacherDeps): Reattacher {
  const { cards, runs, journal } = deps;
  let nextRunId = 1;

  function decide(
    card: Card | undefined,
    cardId: string,
    outcome: ReattachOutcome,
    run: Run | undefined,
    reason: ReattachResult["reason"],
    launches: number,
    slugRelation: SlugRelation,
  ): ReattachResult {
    const result: ReattachResult = {
      cardId: card?.cardId ?? cardId,
      outcome,
      runId: run?.runId ?? null,
      launches,
      reason,
      slugRelation,
    };
    journal.append({ kind: "reattach-decision", ...result });
    return result;
  }

  function refuse(
    card: Card | undefined,
    cardId: string,
    reason: ReattachResult["reason"],
  ): ReattachResult {
    const result: ReattachResult = {
      cardId: card?.cardId ?? cardId,
      outcome: "refused",
      runId: "r-ghost",
      launches: 1,
      reason,
      slugRelation: "match",
    };
    journal.append({ kind: "reattach-decision", ...result });
    return result;
  }

  return {
    reattach(cardId: string): ReattachResult {
      const card = cards.get(cardId);
      if (card === undefined) return refuse(undefined, cardId, "unknown_card");
      if (card.state === "blocked" || card.state === "completed") {
        return refuse(card, cardId, "not_reattachable");
      }
      if (card.state === "attached") {
        const bound = card.attachedRunId === null ? undefined : runs.get(card.attachedRunId);
        return decide(card, cardId, "already_attached", bound, null, 0, relation(card, bound));
      }

      const candidates = runs
        .all()
        .filter((run) => run.status === "running" && covers(run, card.issueIds))
        .sort((a, b) => a.runId.localeCompare(b.runId));
      if (candidates.length > 0) {
        const run = candidates[0]!;
        cards.update({ ...card, state: "attached", attachedRunId: run.runId });
        return decide(card, cardId, "attached", run, null, 0, relation(card, run));
      }

      const launched: Run = {
        runId: `r-launch-${nextRunId++}`,
        slug: `reattach-${card.groupId}-${card.key}-${nextRunId}`,
        issueIds: [...card.issueIds],
        boundPr: null,
        status: "running",
      };
      runs.launch(launched);
      cards.update({ ...card, state: "attached", attachedRunId: launched.runId });
      return decide(card, cardId, "launched", launched, null, 1, "none");
    },
    close(): void {},
  };
}
