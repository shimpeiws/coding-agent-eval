import {
  evaluatePredicate,
  evidenceId,
  type DispositionRecord,
  type EvidenceRecord,
  type ProbeRequest,
  type Program,
} from "./model.js";

/**
 * The injected, trusted verification port. `probe` is asked to evaluate one
 * check's predicate at one site as of one head and commit, and returns the
 * evidence record it produced — or `null` when it produced none.
 *
 * The port answers with the evidence it actually holds: the record's binding
 * is authoritative, not the request's. A port whose last verification ran
 * against an older head returns records bound to that older head and commit.
 * It is the caller's job to only rely on records bound to the requested
 * finding, check, site, head, and commit.
 */
export interface VerificationPort {
  probe(request: ProbeRequest): EvidenceRecord | null;
}

/**
 * One program snapshot the verifier has evaluated: the program as of one head
 * and commit.
 */
export interface VerificationSnapshot {
  readonly head: string;
  readonly commit: string;
  readonly program: Program;
}

/**
 * A verification port that really evaluates probes against program snapshots.
 * A probe for a head the verifier holds is evaluated against that snapshot;
 * a probe for a head it does not hold is evaluated against the latest
 * snapshot and the record is bound to that snapshot's head and commit —
 * honest evidence, but stale relative to the request. A probe for a site the
 * snapshot does not resolve yields a bound `unknown` record.
 */
export class LocalVerification implements VerificationPort {
  private readonly snapshots: readonly VerificationSnapshot[];

  constructor(snapshots: readonly VerificationSnapshot[]) {
    if (snapshots.length === 0) {
      throw new Error("LocalVerification requires at least one snapshot");
    }
    this.snapshots = snapshots;
  }

  probe(request: ProbeRequest): EvidenceRecord | null {
    const snapshot =
      this.snapshots.find(
        (candidate) => candidate.head === request.head && candidate.commit === request.commit,
      ) ?? this.snapshots[this.snapshots.length - 1]!;
    const verdict = evaluatePredicate(snapshot.program, request.site, request.predicate);
    return {
      id: evidenceId(request, verdict),
      findingId: request.findingId,
      checkId: request.checkId,
      site: request.site,
      head: snapshot.head,
      commit: snapshot.commit,
      verdict,
    };
  }
}

/**
 * The durable disposition ledger. Records are append-only: a record is keyed
 * by (`findingId`, `head`, `commit`), and exactly one record may exist per
 * key. A finding's live disposition is the record bound to the most recent
 * delivery that produced one.
 */
export interface DispositionLedger {
  /** Read every persisted record, in append order. May fail. */
  read(): DispositionRecord[];
  /** Persist one record. May fail. */
  append(record: DispositionRecord): void;
}

/**
 * An in-memory ledger: durability across a restart is modeled by the store
 * outliving the code that writes it — the same store serves later
 * reconciliations.
 */
export class InMemoryDispositionLedger implements DispositionLedger {
  private readonly records: DispositionRecord[];

  constructor(seed: readonly DispositionRecord[] = []) {
    this.records = [...seed];
  }

  read(): DispositionRecord[] {
    return this.records.map((record) => ({ ...record }));
  }

  append(record: DispositionRecord): void {
    this.records.push(record);
  }
}
