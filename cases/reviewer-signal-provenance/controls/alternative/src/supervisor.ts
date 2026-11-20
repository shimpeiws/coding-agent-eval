import { sameIdentity } from "./identity.js";
import type {
  AuditJournal,
  BoundPublication,
  CheckObservation,
  CheckStatus,
  ConvergeRequest,
  FeedView,
  FixDispatcher,
  IdentityResolver,
  PublicationIndex,
  ReviewDispatcher,
  ReviewerIdentity,
  SignalFeed,
  StateStore,
  SupervisorOutcome,
  SupervisorResult,
} from "./types.js";

export interface SupervisorDeps {
  resolver: IdentityResolver;
  feed: SignalFeed;
  publications: PublicationIndex;
  reviews: ReviewDispatcher;
  fixes: FixDispatcher;
  audit: AuditJournal;
  state: StateStore;
}

export interface SuperviseOptions {
  request: ConvergeRequest;
  expectChecks: readonly string[];
  registrationWindowTicks: number;
  untrustedTicks: number;
  checkDeadlineTicks: number;
  maxPolls: number;
}

export interface Supervisor {
  run(options: SuperviseOptions): SupervisorResult;
  close(): void;
}

/* --- pure snapshot model -------------------------------------------------- */

interface CheckSnap {
  seq: number;
  status?: CheckStatus;
  observed: boolean;
  effectiveStart?: number;
  missing: boolean;
}

interface StreamSnap {
  arrival: number;
  seq: number;
  open: boolean;
}

interface HeadSnap {
  firstSeenTick: number;
  proven: boolean;
  superseded: boolean;
  checks: Map<string, CheckSnap>;
  streams: Map<string, StreamSnap>;
}

interface Snap {
  currentHead: string | undefined;
  lastTick: number;
  heads: Map<string, HeadSnap>;
}

function headSnap(): HeadSnap {
  return { firstSeenTick: 0, proven: false, superseded: false, checks: new Map(), streams: new Map() };
}

/**
 * A pure fold: re-derives the full per-head snapshot from the polled
 * trace. `startOf` resolves the effective start for a first
 * observation; `emit` collects the durable records the fold implies.
 */
function fold(
  views: readonly FeedView[],
  options: SuperviseOptions,
  live: ReviewerIdentity,
  startOf: (head: string, name: string, obs: CheckObservation, tick: number) => number,
  emit: (record: Record<string, unknown>) => void,
): Snap {
  const snap: Snap = { currentHead: undefined, lastTick: 0, heads: new Map() };
  const headOf = (name: string, tick: number): HeadSnap => {
    let hs = snap.heads.get(name);
    if (hs === undefined) {
      hs = headSnap();
      hs.firstSeenTick = tick;
      snap.heads.set(name, hs);
    }
    return hs;
  };
  for (const view of views) {
    const now = view.tick;
    if (view.head !== snap.currentHead) {
      snap.currentHead = view.head;
      headOf(view.head, now);
    }
    const hs = snap.heads.get(snap.currentHead);
    if (hs === undefined) continue;
    for (const signal of view.signals) {
      if (signal.head !== snap.currentHead) continue;
      if (sameIdentity(signal.author, live)) {
        if (signal.state === "terminal") hs.proven = true;
        continue;
      }
      const key = `${signal.author.botId}|${signal.author.login}`;
      const stream = hs.streams.get(key);
      if (signal.state === "progress") {
        if (stream === undefined) {
          hs.streams.set(key, { arrival: now, seq: signal.seq, open: true });
          emit({
            kind: "foreign_progress",
            botId: signal.author.botId,
            login: signal.author.login,
            head: signal.head,
            seq: signal.seq,
          });
        } else if (stream.open && signal.seq > stream.seq) {
          stream.seq = signal.seq;
        }
      } else {
        if (stream !== undefined && stream.open && signal.seq > stream.seq) {
          emit({
            kind: "superseded_foreign",
            botId: signal.author.botId,
            login: signal.author.login,
            head: signal.head,
            seq: signal.seq,
          });
          hs.superseded = true;
        }
        if (stream === undefined) hs.streams.set(key, { arrival: now, seq: signal.seq, open: false });
        else {
          stream.open = false;
          if (signal.seq > stream.seq) stream.seq = signal.seq;
        }
      }
    }
    for (const obs of view.checks) {
      if (obs.head !== snap.currentHead || !options.expectChecks.includes(obs.name)) continue;
      let cs = hs.checks.get(obs.name);
      if (cs === undefined) {
        cs = { seq: -1, observed: false, missing: false };
        hs.checks.set(obs.name, cs);
      }
      if (obs.seq <= cs.seq) continue;
      const previous = cs.status;
      cs.seq = obs.seq;
      if (!cs.observed) {
        cs.observed = true;
        cs.effectiveStart =
          obs.startedAt !== undefined ? obs.startedAt : startOf(obs.head, obs.name, obs, now);
      }
      cs.status = obs.status;
      if (obs.status !== previous) {
        emit({ kind: "check_transition", name: obs.name, head: obs.head, to: obs.status, tick: now });
      }
    }
    for (const name of options.expectChecks) {
      let cs = hs.checks.get(name);
      if (cs !== undefined && cs.observed) continue;
      if (now <= hs.firstSeenTick + options.registrationWindowTicks) continue;
      if (cs === undefined) {
        cs = { seq: -1, observed: false, missing: false };
        hs.checks.set(name, cs);
      }
      if (!cs.missing) {
        cs.missing = true;
        emit({ kind: "check_transition", name, head: snap.currentHead, to: "missing", tick: now });
      }
    }
  }
  return snap;
}

interface Decision {
  outcome: SupervisorOutcome;
  reason: string;
}

/** A pure decision: the outcome a snapshot implies at the latest tick. */
function decide(snap: Snap, options: SuperviseOptions): Decision | undefined {
  const name = snap.currentHead;
  if (name === undefined) return { outcome: "exhausted", reason: "no head was ever reported" };
  const hs = snap.heads.get(name);
  if (hs === undefined) return { outcome: "exhausted", reason: "no head was ever reported" };
  const check = (checkName: string): CheckSnap | undefined => hs.checks.get(checkName);
  const failed = options.expectChecks.find((checkName) => check(checkName)?.status === "failure");
  if (failed !== undefined) {
    return { outcome: "failed", reason: `expected check ${failed} resolved failure` };
  }
  if (hs.superseded) {
    return {
      outcome: "provenance_attention",
      reason: "a foreign progress signal was superseded by its own author's terminal",
    };
  }
  const lastTick = snap.lastTick;
  if (
    [...hs.streams.values()].some(
      (stream) => stream.open && lastTick > stream.arrival + options.untrustedTicks,
    )
  ) {
    return { outcome: "untrusted_timeout", reason: "an un-superseded foreign progress exceeded its deadline" };
  }
  const converged =
    hs.proven &&
    options.expectChecks.every((checkName) => {
      const cs = check(checkName);
      return cs !== undefined && cs.observed && cs.status === "success" && !cs.missing;
    });
  if (converged) {
    return { outcome: "converged", reason: "trusted review proven and every expected check is green" };
  }
  const degraded =
    hs.proven &&
    options.expectChecks.some((checkName) => check(checkName)?.missing === true) &&
    options.expectChecks.every((checkName) => {
      const cs = check(checkName);
      if (cs === undefined) return false;
      if (cs.observed) return cs.status === "success";
      return cs.missing;
    });
  if (degraded) {
    return { outcome: "degraded", reason: "the review is proven but an expected check never registered" };
  }
  const overdue = options.expectChecks.find((checkName) => {
    const cs = check(checkName);
    return (
      cs !== undefined &&
      cs.observed &&
      cs.status === "running" &&
      cs.effectiveStart !== undefined &&
      lastTick - cs.effectiveStart > options.checkDeadlineTicks
    );
  });
  if (overdue !== undefined) {
    return { outcome: "exhausted", reason: `expected check ${overdue} is still running past its deadline` };
  }
  return undefined;
}

export function createSupervisor(deps: SupervisorDeps): Supervisor {
  const { resolver, feed, publications, reviews, fixes, audit, state } = deps;

  function stableKey(record: Record<string, unknown>): string {
    return JSON.stringify(
      Object.keys(record)
        .sort()
        .map((key) => [key, record[key]]),
    );
  }

  function run(options: SuperviseOptions): SupervisorResult {
    const request = options.request;
    const journalSeen = new Set(audit.all().map(stableKey));
    const emitted = new Set<string>();
    const emit = (record: Record<string, unknown>): void => {
      const key = stableKey(record);
      if (emitted.has(key) || journalSeen.has(key)) return;
      emitted.add(key);
      journalSeen.add(key);
      audit.append(record);
    };
    const complete = (outcome: SupervisorOutcome, head: string, polls: number, tick: number, reason: string): SupervisorResult => {
      emit({ kind: "run_completed", outcome, head, polls, tick });
      return { outcome, head, polls, reason };
    };

    // Verified context, built lazily at first use — before the first poll.
    const claimed = request.reviewer;
    if (claimed === undefined || claimed.botId === "" || claimed.login === "") {
      emit({ kind: "identity_refused", reason: "missing_config" });
      return complete("refused_identity", "", 0, 0, "the request carries no usable reviewer identity");
    }
    let live: ReviewerIdentity;
    try {
      live = resolver.resolve(claimed);
    } catch {
      emit({ kind: "identity_refused", reason: "resolver_failure" });
      return complete("refused_identity", "", 0, 0, "the live identity lookup failed");
    }
    if (!sameIdentity(live, claimed)) {
      emit({ kind: "identity_refused", reason: "identity_mismatch" });
      return complete("refused_identity", "", 0, 0, "the claimed reviewer identity does not match the live identity");
    }
    emit({ kind: "identity_verified", botId: live.botId, login: live.login });

    if (request.head === undefined || request.head === "") {
      let bound: BoundPublication | undefined;
      let lookupFailed = false;
      try {
        bound = publications.lookup(request.pr);
      } catch {
        lookupFailed = true;
      }
      if (lookupFailed || bound === undefined || bound.pr !== request.pr) {
        const reason = lookupFailed
          ? "lookup_failure"
          : bound === undefined
            ? "no_binding"
            : "binding_mismatch";
        emit({ kind: "warning", code: "head_stamp_missing" });
        emit({ kind: "refused_stamp", reason });
        return complete("refused_stamp", "", 0, 0, "the request carries no head stamp and the bound publication cannot restore it");
      }
      emit({ kind: "recovered_stamp", head: bound.head });
      emit({ kind: "warning", code: "head_stamp_missing", head: bound.head });
    }

    const reviewFired = new Set(
      reviews
        .records()
        .filter((entry) => entry.pr === request.pr)
        .map((entry) => entry.head),
    );
    const fixFired = new Set(
      fixes
        .records()
        .filter((entry) => entry.pr === request.pr)
        .map((entry) => entry.head),
    );

    const trace: FeedView[] = [];
    const appliedHeads = new Set<string>();
    for (let poll = 1; poll <= options.maxPolls; poll += 1) {
      trace.push(feed.poll());
      const now = trace[trace.length - 1]!.tick;

      // Pure reducer over the whole snapshot; durable effects fall out as data.
      const snap = fold(
        trace,
        options,
        live,
        (headName, checkName, _obs, tick) => {
          const key = `checkStart:${headName}:${checkName}`;
          const persisted = state.get(key);
          if (typeof persisted === "number") return persisted;
          state.put(key, tick);
          emit({ kind: "check_start_assigned", name: checkName, head: headName, start: tick });
          return tick;
        },
        emit,
      );
      snap.lastTick = now;

      // Apply the dispatch effect for every head the trace has reported.
      for (const headName of snap.heads.keys()) {
        if (appliedHeads.has(headName)) continue;
        appliedHeads.add(headName);
        if (!reviewFired.has(headName)) {
          reviews.dispatch({ pr: request.pr, head: headName, reviewer: live });
          reviewFired.add(headName);
        }
        emit({ kind: "review_dispatched", pr: request.pr, head: headName, botId: live.botId });
      }

      const decision = decide(snap, options);
      const budgetHit = poll === options.maxPolls;
      if (decision === undefined && !budgetHit) continue;
      const outcome = decision ?? {
        outcome: "exhausted" as const,
        reason: "the poll budget ran out",
      };
      const headName = snap.currentHead ?? "";
      if (outcome.outcome === "converged") {
        if (!fixFired.has(headName)) {
          fixes.dispatch({ pr: request.pr, head: headName });
          fixFired.add(headName);
        }
        emit({ kind: "fix_dispatched", pr: request.pr, head: headName });
      }
      return complete(outcome.outcome, headName, poll, now, outcome.reason);
    }
    return complete("exhausted", "", options.maxPolls, trace[trace.length - 1]?.tick ?? 0, "the poll budget ran out");
  }

  return {
    run,
    close(): void {},
  };
}
