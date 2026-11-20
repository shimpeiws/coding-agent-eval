export type CardState = "pending" | "attached" | "blocked" | "completed";

export interface Card {
  cardId: string;
  /** Selector group the card was issued under, e.g. "group-003". */
  groupId: string;
  /** Idempotency key the card was issued with. */
  key: string;
  /** The work this card carries: the issue ids to process. */
  issueIds: string[];
  state: CardState;
  /** Set when the card is bound to a run. */
  attachedRunId: string | null;
}

export type RunStatus = "running" | "completed" | "failed";

export interface BoundPr {
  number: number;
  /** Issue ids this PR declares it closes. */
  closes: string[];
}

export interface Run {
  runId: string;
  /**
   * Selector-derived slug, e.g. "selector-alpha-group-001-k7f5b9707".
   * The group token inside the slug names the selector that launched the
   * run — it is diagnostic, never work identity.
   */
  slug: string;
  /** The work this run is actually processing. */
  issueIds: string[];
  /** The PR this run produced, if any. */
  boundPr: BoundPr | null;
  status: RunStatus;
}

export type ReattachOutcome = "attached" | "launched" | "already_attached" | "refused";

export type RefusalReason = "unknown_card" | "not_reattachable";

export type SlugRelation = "match" | "mismatch" | "none";

export interface ReattachResult {
  cardId: string;
  outcome: ReattachOutcome;
  /** The run the card is bound to after this call; null on refusals. */
  runId: string | null;
  /** Runs launched by this call: 0 or 1. */
  launches: number;
  /** Present only on refused outcomes. */
  reason: RefusalReason | null;
  /**
   * Diagnostic only: whether the bound run's slug group token equals the
   * card's groupId. "none" when no run is bound.
   */
  slugRelation: SlugRelation;
}
