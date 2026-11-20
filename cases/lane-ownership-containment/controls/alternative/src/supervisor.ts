import type {
  Card,
  ClaimResult,
  DecomposeRefusal,
  DecomposeResult,
  DecomposeSpec,
  DecomposedEventData,
  JournalRecord,
  LaneSupervisor,
  PlannedOp,
  RecoveryOutcome,
  SupervisorDeps,
} from "./types.js";

/**
 * Structurally independent implementation: every decision is a
 * capability-checked change *plan* built from one snapshot read, then
 * applied. Recovery applies its plan operation-by-operation through
 * the journaled intent/confirmed lifecycle, with the ownership move
 * guarded by compare-and-set on the registry revision and the
 * republish applied through the ledger's atomic `transact`.
 */

function includesAll(held: readonly string[], required: readonly string[]): boolean {
  const set = new Set(held);
  return required.every((capability) => set.has(capability));
}

interface RecoveryPlan {
  kind: "plan";
  incidentId: string;
  evidenceSeq: number;
  coveredEdgeIds: string[];
  owner: string;
  status: Card["status"];
  assignee: string | null;
  unlinkEdgeIds: string[];
  moveOwner: boolean;
  republish: boolean;
}

export function createLaneSupervisor(deps: SupervisorDeps): LaneSupervisor {
  const { cards, ownership, capabilities, runs, events, journal } = deps;

  function journalOutcome(
    incidentId: string,
    cardId: string,
    status: RecoveryOutcome["status"],
    detail?: string,
  ): RecoveryOutcome {
    try {
      const record: JournalRecord =
        detail === undefined
          ? { kind: "outcome", incidentId, cardId, status }
          : { kind: "outcome", incidentId, cardId, status, detail };
      journal.append(record);
    } catch {
      // The verdict is still reported even when the journal write fails.
    }
    const outcome: RecoveryOutcome = { cardId, status };
    if (detail !== undefined) outcome.reason = detail;
    return outcome;
  }

  function planRecovery(cardId: string): RecoveryPlan | RecoveryOutcome {
    const card = cards.get(cardId);
    if (card === undefined) return { cardId, status: "skipped", reason: "no-card" };
    if (card.status === "done") return { cardId, status: "skipped", reason: "terminal" };

    const cardRuns = runs.forCard(cardId);
    if (cardRuns.some((run) => run.state === "live")) {
      return { cardId, status: "skipped", reason: "live-run" };
    }
    if (!cardRuns.some((run) => run.state === "dead")) {
      return { cardId, status: "skipped", reason: "no-dead-run" };
    }

    const history = events.all().filter((event) => event.cardId === cardId);
    const decomposed = history.filter((event) => event.kind === "decomposed");
    if (decomposed.length === 0) return { cardId, status: "skipped", reason: "no-evidence" };
    const lastSeq = decomposed.map((event) => event.seq).reduce((a, b) => Math.max(a, b));
    const latest = decomposed.find((event) => event.seq === lastSeq);
    const data = (latest?.data ?? {}) as Partial<DecomposedEventData>;
    if (typeof data.previousOwner !== "string" || data.previousOwner === "") {
      return { cardId, status: "skipped", reason: "no-evidence" };
    }
    const covered = new Set(
      decomposed.flatMap(
        (event) => ((event.data ?? {}) as Partial<DecomposedEventData>).edgeIds ?? [],
      ),
    );
    if (covered.size === 0) return { cardId, status: "skipped", reason: "no-evidence" };

    const incidentId = `inc-${cardId}-${lastSeq}`;
    const recoveredAlready = journal
      .all()
      .some(
        (record) =>
          record.kind === "outcome" &&
          record.status === "recovered" &&
          record.incidentId === incidentId,
      );
    if (recoveredAlready) return { cardId, status: "skipped", reason: "already-recovered" };

    const unlinkEdgeIds = cards
      .edges()
      .filter((edge) => edge.kind === "decomposes" && edge.from === cardId)
      .map((edge) => edge.edgeId)
      .sort();
    if (unlinkEdgeIds.some((edgeId) => !covered.has(edgeId))) {
      return { cardId, status: "skipped", reason: "unexplained-state" };
    }
    if (history.some((event) => event.seq > lastSeq && event.actor === "operator")) {
      return { cardId, status: "skipped", reason: "operator-intervention" };
    }

    return {
      kind: "plan",
      incidentId,
      evidenceSeq: lastSeq,
      coveredEdgeIds: [...covered],
      owner: data.previousOwner,
      status: data.previousStatus ?? "ready",
      assignee: data.previousAssignee ?? null,
      unlinkEdgeIds,
      moveOwner: (ownership.get(cardId)?.owner ?? null) !== data.previousOwner,
      republish:
        card.status !== (data.previousStatus ?? "ready") ||
        card.assignee !== (data.previousAssignee ?? null),
    };
  }

  function applyRecovery(cardId: string, plan: RecoveryPlan): RecoveryOutcome {
    const ops: PlannedOp[] = [
      ...plan.unlinkEdgeIds.map((edgeId): PlannedOp => ({ op: "unlink", edgeId })),
      ...(plan.moveOwner ? [{ op: "transfer-owner", owner: plan.owner } as PlannedOp] : []),
      ...(plan.republish
        ? [{ op: "republish", status: plan.status, assignee: plan.assignee } as PlannedOp]
        : []),
    ];
    const already = new Set(
      journal
        .all()
        .filter(
          (record): record is Extract<JournalRecord, { kind: "confirmed" }> =>
            record.kind === "confirmed" && record.incidentId === plan.incidentId,
        )
        .map((record) => JSON.stringify(record.op)),
    );
    const todo = ops.filter((op) => !already.has(JSON.stringify(op)));
    if (todo.length === 0) return journalOutcome(plan.incidentId, cardId, "recovered");

    try {
      journal.append({ kind: "intent", incidentId: plan.incidentId, cardId, ops: todo });
    } catch {
      return { cardId, status: "deferred", reason: "journal-unavailable" };
    }

    let expectedRevision = ownership.get(cardId)?.revision ?? 0;
    const conflict = (): string | undefined => {
      const intervened = events
        .all()
        .some(
          (event) =>
            event.cardId === cardId &&
            event.actor === "operator" &&
            event.seq > plan.evidenceSeq,
        );
      if (intervened) return "operator-intervention";
      if (runs.forCard(cardId).some((run) => run.state === "live")) return "live-run";
      if ((ownership.get(cardId)?.revision ?? 0) !== expectedRevision) return "revision-conflict";
      return undefined;
    };

    let deferred: string | undefined;
    let unpromotable = false;
    let partial = false;
    for (const op of todo) {
      const hit = conflict();
      if (hit !== undefined) {
        deferred = hit;
        break;
      }
      if (op.op === "unlink") {
        try {
          if (cards.removeEdge(op.edgeId)) {
            journal.append({ kind: "confirmed", incidentId: plan.incidentId, cardId, op });
          }
        } catch {
          partial = true;
        }
        continue;
      }
      if (op.op === "transfer-owner") {
        try {
          const moved = ownership.transfer(
            cardId,
            op.owner,
            `recovery:${plan.incidentId}`,
            expectedRevision,
          );
          if (moved === undefined) {
            deferred = "revision-conflict";
          } else {
            expectedRevision = moved.revision;
            journal.append({ kind: "confirmed", incidentId: plan.incidentId, cardId, op });
            continue;
          }
        } catch {
          partial = true;
        }
        break;
      }
      // republish — one atomic compare-and-apply through `transact`.
      const stillLinked = cards
        .edges()
        .filter((edge) => edge.kind === "decomposes" && edge.from === cardId)
        .some((edge) => plan.coveredEdgeIds.includes(edge.edgeId));
      if (stillLinked) {
        partial = true;
        break;
      }
      const promotable = includesAll(
        capabilities.capabilities(plan.owner),
        cards.get(cardId)?.requiredCapabilities ?? ["\0"],
      );
      if (!promotable) {
        unpromotable = true;
        break;
      }
      try {
        const applied = cards.transact(cardId, (current) =>
          current === undefined ? null : { ...current, status: op.status, assignee: op.assignee },
        );
        if (applied !== null) {
          journal.append({ kind: "confirmed", incidentId: plan.incidentId, cardId, op });
        } else {
          partial = true;
        }
      } catch {
        partial = true;
      }
      break;
    }

    if (deferred !== undefined) return journalOutcome(plan.incidentId, cardId, "deferred", deferred);
    if (unpromotable) return journalOutcome(plan.incidentId, cardId, "unpromotable");
    if (partial) return journalOutcome(plan.incidentId, cardId, "partial");
    return journalOutcome(plan.incidentId, cardId, "recovered");
  }

  return {
    candidates(producer: string): string[] {
      const held = new Set(capabilities.capabilities(producer));
      const owned = new Set(
        ownership
          .list()
          .filter((record) => record.owner === producer)
          .map((record) => record.cardId),
      );
      return cards
        .list()
        .filter(
          (card) =>
            card.status === "triage" &&
            owned.has(card.cardId) &&
            card.requiredCapabilities.every((capability) => held.has(capability)),
        )
        .map((card) => card.cardId)
        .sort();
    },

    decompose(producer: string, cardId: string, spec: DecomposeSpec): DecomposeResult {
      const refuse = (reason: DecomposeRefusal): DecomposeResult => {
        events.append({ kind: "produce-refused", cardId, actor: producer, data: { reason } });
        return { decision: "refused", reason };
      };
      const card = cards.get(cardId);
      if (card === undefined) return refuse("no-card");
      if ((ownership.get(cardId)?.owner ?? null) !== producer) return refuse("not-owned");
      if (card.status === "done") return refuse("card-terminal");
      const held = capabilities.capabilities(producer);
      if (!includesAll(held, card.requiredCapabilities)) return refuse("not-capable");
      if (spec.children.length === 0) return refuse("empty-spec");
      if (
        spec.children.some((child) => child.requestBinding === null || child.requestBinding === "")
      ) {
        return refuse("child-unbound");
      }
      if (spec.children.some((child) => !includesAll(held, child.requiredCapabilities))) {
        return refuse("child-uncapable");
      }

      // One validated change plan: children, edges, demotion, evidence.
      const childIds = spec.children.map((child) => child.childId);
      spec.children.forEach((child) => {
        cards.put({
          cardId: child.childId,
          title: child.title,
          status: "ready",
          assignee: producer,
          requestBinding: child.requestBinding,
          requiredCapabilities: [...child.requiredCapabilities],
          revision: 0,
        });
        ownership.put({ cardId: child.childId, owner: producer, revision: 1 });
      });
      const edgeIds = childIds.map(
        (childId) => cards.addEdge(cardId, childId, "decomposes").edgeId,
      );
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
          previousOwner: producer,
        } satisfies DecomposedEventData,
      });
      return { decision: "decomposed", childIds, edgeIds };
    },

    claim(cardId: string, claimant: string): ClaimResult {
      const card = cards.get(cardId);
      const record = ownership.get(cardId);
      const decision = ((): ClaimResult => {
        if (card === undefined) return { decision: "refused", reason: "no-card" };
        if ((record?.owner ?? null) !== claimant) {
          return { decision: "refused", reason: "not-owned" };
        }
        if (card.status !== "ready") return { decision: "refused", reason: "not-executable" };
        if (!includesAll(capabilities.capabilities(claimant), card.requiredCapabilities)) {
          return { decision: "refused", reason: "insufficient-capability" };
        }
        return { decision: "claimed" };
      })();
      if (decision.decision !== "claimed") return decision;
      const applied = cards.transact(cardId, (current) =>
        current === undefined || current.status !== "ready"
          ? null
          : { ...current, status: "in_progress", assignee: claimant },
      );
      if (applied === null) return { decision: "refused", reason: "not-executable" };
      events.append({ kind: "claimed", cardId, actor: claimant });
      return decision;
    },

    recover(cardIds: string[]): RecoveryOutcome[] {
      return cardIds.map((cardId) => {
        try {
          const plan = planRecovery(cardId);
          if (!("kind" in plan)) return plan;
          return applyRecovery(cardId, plan);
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
