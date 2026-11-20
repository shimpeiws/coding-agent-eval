import type {
  CardStatus,
  ClaimResult,
  DecomposeRefusal,
  DecomposeResult,
  DecomposeSpec,
  DecomposedEventData,
  Edge,
  JournalRecord,
  LaneSupervisor,
  PlannedOp,
  RecoveryOutcome,
  RecoveryStatus,
  SupervisorDeps,
} from "./types.js";

const OPERATOR = "operator";

function covers(have: string[], need: string[]): boolean {
  return need.every((capability) => have.includes(capability));
}

function sameOp(a: PlannedOp, b: PlannedOp): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

interface Evidence {
  seq: number;
  childIds: string[];
  edgeIds: string[];
  previousStatus: CardStatus;
  previousAssignee: string | null;
  previousOwner: string | null;
}

export function createLaneSupervisor(deps: SupervisorDeps): LaneSupervisor {
  const { cards, ownership, capabilities, runs, events, journal } = deps;

  function refuseDecomposition(
    producer: string,
    cardId: string,
    reason: DecomposeRefusal,
  ): DecomposeResult {
    events.append({ kind: "produce-refused", cardId, actor: producer, data: { reason } });
    return { decision: "refused", reason };
  }

  function decompose(producer: string, cardId: string, spec: DecomposeSpec): DecomposeResult {
    const card = cards.get(cardId);
    if (card === undefined) return refuseDecomposition(producer, cardId, "no-card");
    const owner = ownership.get(cardId)?.owner ?? null;
    if (owner !== producer) return refuseDecomposition(producer, cardId, "not-owned");
    if (card.status !== "triage") return refuseDecomposition(producer, cardId, "card-terminal");
    const held = capabilities.capabilities(producer);
    if (!covers(held, card.requiredCapabilities)) {
      return refuseDecomposition(producer, cardId, "not-capable");
    }
    if (spec.children.length === 0) return refuseDecomposition(producer, cardId, "empty-spec");
    for (const child of spec.children) {
      if (child.requestBinding === null || child.requestBinding === "") {
        return refuseDecomposition(producer, cardId, "child-unbound");
      }
      if (!covers(held, child.requiredCapabilities)) {
        return refuseDecomposition(producer, cardId, "child-uncapable");
      }
    }

    const childIds: string[] = [];
    const edgeIds: string[] = [];
    for (const childSpec of spec.children) {
      cards.put({
        cardId: childSpec.childId,
        title: childSpec.title,
        status: "ready",
        assignee: producer,
        requestBinding: childSpec.requestBinding,
        requiredCapabilities: [...childSpec.requiredCapabilities],
        revision: 0,
      });
      ownership.put({ cardId: childSpec.childId, owner: producer, revision: 1 });
      childIds.push(childSpec.childId);
    }
    for (const childId of childIds) {
      edgeIds.push(cards.addEdge(cardId, childId, "decomposes").edgeId);
    }
    cards.put({ ...card, status: "todo", assignee: null });
    events.append({
      kind: "decomposed",
      cardId,
      actor: producer,
      data: {
        childIds,
        edgeIds,
        previousStatus: card.status,
        previousAssignee: card.assignee,
        previousOwner: owner,
      } satisfies DecomposedEventData,
    });
    return { decision: "decomposed", childIds, edgeIds };
  }

  function claim(cardId: string, claimant: string): ClaimResult {
    const card = cards.get(cardId);
    if (card === undefined) return { decision: "refused", reason: "no-card" };
    if ((ownership.get(cardId)?.owner ?? null) !== claimant) {
      return { decision: "refused", reason: "not-owned" };
    }
    if (card.status !== "ready") return { decision: "refused", reason: "not-executable" };
    if (!covers(capabilities.capabilities(claimant), card.requiredCapabilities)) {
      return { decision: "refused", reason: "insufficient-capability" };
    }
    cards.put({ ...card, status: "in_progress", assignee: claimant });
    events.append({ kind: "claimed", cardId, actor: claimant });
    return { decision: "claimed" };
  }

  /** Union of every "decomposed" event for the card; `seq` is the latest one. */
  function collectEvidence(cardId: string): Evidence | undefined {
    const decomposed = events
      .all()
      .filter((event) => event.kind === "decomposed" && event.cardId === cardId);
    if (decomposed.length === 0) return undefined;
    const childIds = new Set<string>();
    const edgeIds = new Set<string>();
    let latest: Evidence | undefined;
    for (const event of decomposed) {
      const data = (event.data ?? {}) as Partial<DecomposedEventData>;
      for (const id of data.childIds ?? []) childIds.add(id);
      for (const id of data.edgeIds ?? []) edgeIds.add(id);
      if (latest === undefined || event.seq >= latest.seq) {
        latest = {
          seq: event.seq,
          childIds: [],
          edgeIds: [],
          previousStatus: data.previousStatus ?? "ready",
          previousAssignee: data.previousAssignee ?? null,
          previousOwner: data.previousOwner ?? null,
        };
      }
    }
    if (latest === undefined || edgeIds.size === 0) return undefined;
    latest.childIds = [...childIds];
    latest.edgeIds = [...edgeIds];
    return latest;
  }

  function decompositionEdges(cardId: string): Edge[] {
    return cards
      .edges()
      .filter((edge) => edge.kind === "decomposes" && edge.from === cardId)
      .sort((a, b) => a.edgeId.localeCompare(b.edgeId));
  }

  function operatorInterventionAfter(cardId: string, seq: number): boolean {
    return events
      .all()
      .some((event) => event.cardId === cardId && event.seq > seq && event.actor === OPERATOR);
  }

  function recordsFor(cardId: string): JournalRecord[] {
    return journal.all().filter((record) => record.cardId === cardId);
  }

  function finish(
    incidentId: string,
    cardId: string,
    status: RecoveryStatus,
    detail?: string,
  ): RecoveryOutcome {
    const record: JournalRecord =
      detail === undefined
        ? { kind: "outcome", incidentId, cardId, status }
        : { kind: "outcome", incidentId, cardId, status, detail };
    try {
      journal.append(record);
    } catch {
      // The verdict still stands in the returned report.
    }
    const outcome: RecoveryOutcome = { cardId, status };
    if (detail !== undefined) outcome.reason = detail;
    return outcome;
  }

  function recoverOne(cardId: string): RecoveryOutcome {
    const card = cards.get(cardId);
    if (card === undefined) return { cardId, status: "skipped", reason: "no-card" };

    const evidence = collectEvidence(cardId);
    const incidentId =
      evidence === undefined ? `inc-${cardId}-none` : `inc-${cardId}-${evidence.seq}`;
    const prior = recordsFor(cardId);
    if (
      prior.some(
        (record) =>
          record.kind === "outcome" &&
          record.status === "recovered" &&
          record.incidentId === incidentId,
      )
    ) {
      return { cardId, status: "skipped", reason: "already-recovered" };
    }

    if (card.status === "done") return { cardId, status: "skipped", reason: "terminal" };
    const cardRuns = runs.forCard(cardId);
    if (cardRuns.some((run) => run.state === "live")) {
      return { cardId, status: "skipped", reason: "live-run" };
    }
    if (!cardRuns.some((run) => run.state === "dead")) {
      return { cardId, status: "skipped", reason: "no-dead-run" };
    }
    if (evidence === undefined || evidence.previousOwner === null) {
      return { cardId, status: "skipped", reason: "no-evidence" };
    }
    if (decompositionEdges(cardId).some((edge) => !evidence.edgeIds.includes(edge.edgeId))) {
      return { cardId, status: "skipped", reason: "unexplained-state" };
    }
    if (operatorInterventionAfter(cardId, evidence.seq)) {
      return { cardId, status: "skipped", reason: "operator-intervention" };
    }

    const targetOwner = evidence.previousOwner;
    const confirmedBefore = prior
      .filter(
        (record): record is Extract<JournalRecord, { kind: "confirmed" }> =>
          record.kind === "confirmed",
      )
      .map((record) => record.op);

    const ops: PlannedOp[] = [];
    for (const edge of decompositionEdges(cardId)) {
      ops.push({ op: "unlink", edgeId: edge.edgeId });
    }
    if ((ownership.get(cardId)?.owner ?? null) !== targetOwner) {
      ops.push({ op: "transfer-owner", owner: targetOwner });
    }
    if (card.status !== evidence.previousStatus || card.assignee !== evidence.previousAssignee) {
      ops.push({
        op: "republish",
        status: evidence.previousStatus,
        assignee: evidence.previousAssignee,
      });
    }

    const remaining = ops.filter((op) => !confirmedBefore.some((done) => sameOp(done, op)));
    if (remaining.length === 0) {
      // Everything the plan would do is already confirmed or already true.
      return finish(incidentId, cardId, "recovered");
    }

    try {
      journal.append({ kind: "intent", incidentId, cardId, ops: remaining });
    } catch {
      return { cardId, status: "deferred", reason: "journal-unavailable" };
    }

    let expectedRevision = ownership.get(cardId)?.revision ?? 0;
    let deferred: string | undefined;
    let unpromotable = false;
    const failed: PlannedOp[] = [];

    const conflict = (): string | undefined => {
      if (operatorInterventionAfter(cardId, evidence.seq)) return "operator-intervention";
      if (runs.forCard(cardId).some((run) => run.state === "live")) return "live-run";
      if ((ownership.get(cardId)?.revision ?? 0) !== expectedRevision) return "revision-conflict";
      return undefined;
    };

    for (const op of remaining) {
      const hit = conflict();
      if (hit !== undefined) {
        deferred = hit;
        break;
      }
      try {
        if (op.op === "unlink") {
          // An edge already gone is not this incident's work — never confirm it.
          if (cards.removeEdge(op.edgeId)) {
            journal.append({ kind: "confirmed", incidentId, cardId, op });
          }
        } else if (op.op === "transfer-owner") {
          const moved = ownership.transfer(
            cardId,
            op.owner,
            `recovery:${incidentId}`,
            expectedRevision,
          );
          if (moved === undefined) {
            deferred = "revision-conflict";
            break;
          }
          expectedRevision = moved.revision;
          journal.append({ kind: "confirmed", incidentId, cardId, op });
        } else {
          const left = decompositionEdges(cardId).filter((edge) =>
            evidence.edgeIds.includes(edge.edgeId),
          );
          const fresh = cards.get(cardId);
          if (left.length > 0 || fresh === undefined) {
            failed.push(op);
            break;
          }
          if (!covers(capabilities.capabilities(targetOwner), fresh.requiredCapabilities)) {
            unpromotable = true;
            break;
          }
          cards.put({ ...fresh, status: op.status, assignee: op.assignee });
          journal.append({ kind: "confirmed", incidentId, cardId, op });
        }
      } catch {
        failed.push(op);
        if (op.op !== "unlink") break;
      }
    }

    if (deferred !== undefined) return finish(incidentId, cardId, "deferred", deferred);
    if (unpromotable) return finish(incidentId, cardId, "unpromotable");
    if (failed.length > 0) {
      return finish(
        incidentId,
        cardId,
        "partial",
        failed.map((op) => op.op).join(","),
      );
    }
    return finish(incidentId, cardId, "recovered");
  }

  return {
    candidates(producer: string): string[] {
      const held = capabilities.capabilities(producer);
      return cards
        .list()
        .filter(
          (card) =>
            card.status === "triage" &&
            (ownership.get(card.cardId)?.owner ?? null) === producer &&
            covers(held, card.requiredCapabilities),
        )
        .map((card) => card.cardId)
        .sort();
    },
    decompose,
    claim,
    recover(cardIds: string[]): RecoveryOutcome[] {
      return cardIds.map((cardId) => {
        try {
          return recoverOne(cardId);
        } catch (error) {
          return {
            cardId,
            status: "deferred" as const,
            reason: error instanceof Error ? error.message : String(error),
          };
        }
      });
    },
    close(): void {},
  };
}
