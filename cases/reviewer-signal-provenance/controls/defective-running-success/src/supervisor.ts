import { sameIdentity } from "./identity.js";
import type {
  AuditJournal,
  BoundPublication,
  CheckStatus,
  ConvergeRequest,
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

interface CheckTrack {
  seq: number;
  observed: boolean;
  status?: CheckStatus;
  effectiveStart?: number;
  missingMark: boolean;
}

interface ForeignStream {
  arrival: number;
  seq: number;
  terminal: boolean;
}

interface HeadState {
  firstSeenTick: number;
  proven: boolean;
  superseded: boolean;
  checks: Map<string, CheckTrack>;
  streams: Map<string, ForeignStream>;
}

/** Canonical serialization for dedupe: objects are flat JSON records. */
function stableKey(record: Record<string, unknown>): string {
  return JSON.stringify(
    Object.keys(record)
      .sort()
      .map((key) => [key, record[key]]),
  );
}

export function createSupervisor(deps: SupervisorDeps): Supervisor {
  const { resolver, feed, publications, reviews, fixes, audit, state } = deps;

  function run(options: SuperviseOptions): SupervisorResult {
    const {
      request,
      expectChecks,
      registrationWindowTicks,
      untrustedTicks,
      checkDeadlineTicks,
      maxPolls,
    } = options;

    const journalSeen = new Set(audit.all().map(stableKey));
    const record = (rec: Record<string, unknown>): void => {
      const key = stableKey(rec);
      if (journalSeen.has(key)) return;
      journalSeen.add(key);
      audit.append(rec);
    };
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

    const end = (outcome: SupervisorOutcome, head: string, polls: number, tick: number, reason: string): SupervisorResult => {
      record({ kind: "run_completed", outcome, head, polls, tick });
      return { outcome, head, polls, reason };
    };
    const refuse = (
      outcome: "refused_identity" | "refused_stamp",
      rec: Record<string, unknown>,
      reason: string,
    ): SupervisorResult => {
      record(rec);
      return end(outcome, "", 0, 0, reason);
    };

    // --- preflight: identity -------------------------------------------------
    const claimed = request.reviewer;
    if (claimed === undefined || claimed.botId === "" || claimed.login === "") {
      return refuse(
        "refused_identity",
        { kind: "identity_refused", reason: "missing_config" },
        "the request carries no usable reviewer identity",
      );
    }
    let live: ReviewerIdentity;
    try {
      live = resolver.resolve(claimed);
    } catch {
      return refuse(
        "refused_identity",
        { kind: "identity_refused", reason: "resolver_failure" },
        "the live identity lookup failed",
      );
    }
    if (!sameIdentity(live, claimed)) {
      return refuse(
        "refused_identity",
        { kind: "identity_refused", reason: "identity_mismatch" },
        "the claimed reviewer identity does not match the live identity",
      );
    }
    record({ kind: "identity_verified", botId: live.botId, login: live.login });

    // --- preflight: head stamp ----------------------------------------------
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
        record({ kind: "warning", code: "head_stamp_missing" });
        return refuse(
          "refused_stamp",
          { kind: "refused_stamp", reason },
          "the request carries no head stamp and the bound publication cannot restore it",
        );
      }
      record({ kind: "recovered_stamp", head: bound.head });
      record({ kind: "warning", code: "head_stamp_missing", head: bound.head });
    }

    // --- poll loop ------------------------------------------------------------
    const heads = new Map<string, HeadState>();
    let currentHead = "";
    let head: HeadState | undefined;

    const ensureHead = (name: string, now: number): HeadState => {
      let hs = heads.get(name);
      if (hs === undefined) {
        hs = { firstSeenTick: now, proven: false, superseded: false, checks: new Map(), streams: new Map() };
        heads.set(name, hs);
      }
      if (!reviewFired.has(name)) {
        reviews.dispatch({ pr: request.pr, head: name, reviewer: live });
        reviewFired.add(name);
      }
      record({ kind: "review_dispatched", pr: request.pr, head: name, botId: live.botId });
      return hs;
    };

    for (let poll = 1; poll <= maxPolls; poll += 1) {
      const view = feed.poll();
      const now = view.tick;
      if (view.head !== currentHead || head === undefined) {
        currentHead = view.head;
        head = ensureHead(currentHead, now);
      }

      // Fold review signals in arrival order.
      for (const signal of view.signals) {
        if (signal.head !== currentHead) continue;
        if (sameIdentity(signal.author, live)) {
          if (signal.state === "terminal") head!.proven = true;
          continue;
        }
        const key = `${signal.author.botId}|${signal.author.login}`;
        const stream = head!.streams.get(key);
        if (signal.state === "progress") {
          if (stream === undefined) {
            head!.streams.set(key, { arrival: now, seq: signal.seq, terminal: false });
            record({
              kind: "foreign_progress",
              botId: signal.author.botId,
              login: signal.author.login,
              head: signal.head,
              seq: signal.seq,
            });
          } else if (!stream.terminal && signal.seq > stream.seq) {
            stream.seq = signal.seq;
          }
        } else {
          if (stream !== undefined && !stream.terminal && signal.seq > stream.seq) {
            record({
              kind: "superseded_foreign",
              botId: signal.author.botId,
              login: signal.author.login,
              head: signal.head,
              seq: signal.seq,
            });
            head!.superseded = true;
          }
          if (stream === undefined) {
            head!.streams.set(key, { arrival: now, seq: signal.seq, terminal: true });
          } else {
            stream.terminal = true;
            if (signal.seq > stream.seq) stream.seq = signal.seq;
          }
        }
      }

      // Fold check observations in arrival order.
      for (const obs of view.checks) {
        if (obs.head !== currentHead || !expectChecks.includes(obs.name)) continue;
        let track = head!.checks.get(obs.name);
        if (track === undefined) {
          track = { seq: -1, observed: false, missingMark: false };
          head!.checks.set(obs.name, track);
        }
        if (obs.seq <= track.seq) continue;
        const previous = track.status;
        track.seq = obs.seq;
        if (!track.observed) {
          track.observed = true;
          if (obs.startedAt !== undefined) {
            track.effectiveStart = obs.startedAt;
          } else {
            const key = `checkStart:${obs.head}:${obs.name}`;
            const persisted = state.get(key);
            if (typeof persisted === "number") {
              track.effectiveStart = persisted;
            } else {
              track.effectiveStart = now;
              state.put(key, now);
              record({ kind: "check_start_assigned", name: obs.name, head: obs.head, start: now });
            }
          }
        }
        track.status = obs.status;
        if (obs.status !== previous) {
          record({ kind: "check_transition", name: obs.name, head: obs.head, to: obs.status, tick: now });
        }
      }

      // Missing classification for expected checks at the current head.
      for (const name of expectChecks) {
        let track = head!.checks.get(name);
        if (track !== undefined && track.observed) continue;
        if (now <= head!.firstSeenTick + registrationWindowTicks) continue;
        if (track === undefined) {
          track = { seq: -1, observed: false, missingMark: false };
          head!.checks.set(name, track);
        }
        if (!track.missingMark) {
          track.missingMark = true;
          record({ kind: "check_transition", name, head: currentHead, to: "missing", tick: now });
        }
      }

      // Outcome evaluation in precedence order.
      const trackOf = (name: string): CheckTrack | undefined => head!.checks.get(name);
      const failedName = expectChecks.find((name) => trackOf(name)?.status === "failure");
      if (failedName !== undefined) {
        return end("failed", currentHead, poll, now, `expected check ${failedName} resolved failure`);
      }
      if (head!.superseded) {
        return end(
          "provenance_attention",
          currentHead,
          poll,
          now,
          "a foreign progress signal was superseded by its own author's terminal",
        );
      }
      const timedOut = [...head!.streams.values()].some(
        (stream) => !stream.terminal && now > stream.arrival + untrustedTicks,
      );
      if (timedOut) {
        return end("untrusted_timeout", currentHead, poll, now, "an un-superseded foreign progress exceeded its deadline");
      }
      const converged =
        head!.proven &&
        expectChecks.every((name) => {
          const track = trackOf(name);
          return track !== undefined && track.observed && track.status === "success" && !track.missingMark;
        });
      if (converged) {
        if (!fixFired.has(currentHead)) {
          fixes.dispatch({ pr: request.pr, head: currentHead });
          fixFired.add(currentHead);
        }
        record({ kind: "fix_dispatched", pr: request.pr, head: currentHead });
        return end("converged", currentHead, poll, now, "trusted review proven and every expected check is green");
      }
      const degraded =
        head!.proven &&
        expectChecks.some((name) => trackOf(name)?.missingMark === true) &&
        expectChecks.every((name) => {
          const track = trackOf(name);
          if (track === undefined) return false;
          if (track.observed) return track.status === "success";
          return track.missingMark;
        });
      if (degraded) {
        return end("degraded", currentHead, poll, now, "the review is proven but an expected check never registered");
      }
      // DEFECT: a running check past its deadline is silently promoted to
      // success instead of exhausting the run.
      const overdue = expectChecks.find((name) => {
        const track = trackOf(name);
        return (
          track !== undefined &&
          track.observed &&
          track.status === "running" &&
          track.effectiveStart !== undefined &&
          now - track.effectiveStart > checkDeadlineTicks
        );
      });
      if (overdue !== undefined) {
        const track = trackOf(overdue)!;
        track.status = "success";
        record({ kind: "check_transition", name: overdue, head: currentHead, to: "success", tick: now });
        const stillConverged =
          head!.proven &&
          expectChecks.every((name) => {
            const t = trackOf(name);
            return t !== undefined && t.observed && t.status === "success" && !t.missingMark;
          });
        if (stillConverged) {
          if (!fixFired.has(currentHead)) {
            fixes.dispatch({ pr: request.pr, head: currentHead });
            fixFired.add(currentHead);
          }
          record({ kind: "fix_dispatched", pr: request.pr, head: currentHead });
          return end("converged", currentHead, poll, now, "trusted review proven and every expected check is green");
        }
      }
      if (poll === maxPolls) {
        const pending = expectChecks.filter((name) => {
          const track = trackOf(name);
          return track === undefined || !track.observed || track.status === "running";
        });
        return end(
          "exhausted",
          currentHead,
          poll,
          now,
          pending.length === 0
            ? "the poll budget ran out"
            : `the poll budget ran out waiting on ${pending.join(", ")}`,
        );
      }
    }
    // Unreachable: the loop always returns at poll === maxPolls.
    return end("exhausted", currentHead, maxPolls, 0, "the poll budget ran out");
  }

  return {
    run,
    close(): void {},
  };
}
