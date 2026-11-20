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
 * DEFECTIVE: the candidate search is skipped for pending cards — every
 * pending reattach launches a fresh run, duplicating work already in
 * flight whenever a matching running run exists.
 */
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

  return {
    reattach(cardId: string): ReattachResult {
      const card = cards.get(cardId);
      if (card === undefined) return decide(undefined, cardId, "refused", undefined, "unknown_card", 0, "none");
      if (card.state === "blocked" || card.state === "completed") {
        return decide(card, cardId, "refused", undefined, "not_reattachable", 0, "none");
      }
      if (card.state === "attached") {
        const bound = card.attachedRunId === null ? undefined : runs.get(card.attachedRunId);
        return decide(card, cardId, "already_attached", bound, null, 0, relation(card, bound));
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
