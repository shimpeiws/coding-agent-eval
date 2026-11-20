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
 * DEFECTIVE: slug group tokens are consulted as a preference — a
 * running run whose slug names the card's group binds ahead of any
 * identity match, so a slug-matching run doing different work can be
 * bound instead of the run carrying the card's issues.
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

      const running = runs.all().filter((run) => run.status === "running");
      const slugPreferred = running
        .filter((run) => slugGroup(run.slug) === card.groupId)
        .sort((a, b) => a.runId.localeCompare(b.runId));
      const identity = running
        .filter((run) => covers(run, card.issueIds))
        .sort((a, b) => a.runId.localeCompare(b.runId));
      const run = slugPreferred[0] ?? identity[0];
      if (run !== undefined) {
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
